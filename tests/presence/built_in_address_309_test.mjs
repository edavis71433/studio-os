// ── A site with no domain of its own waits for Google (builder item 309) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/built_in_address_309_test.mjs
// Until a real domain is connected a site answers at its built-in address (presence-<12 hex>.netlify.app), open to
// Google from its first publish. Now its pages there ask search engines to leave them out, and its sitemap isn't
// offered. The rule above all: a site on its own domain is never told noindex. A published page is a fixed file and the
// host serves the same files at every address, so a noindex written into the file, or into _headers, would follow the
// site onto a domain connected later. It depends on the address the page is read at, never on what the publish knew.
// The publish runs for real on the in-memory database; the host (Netlify) and the photo store are stand-ins, as in
// new_address_icons_523_528_test.mjs. Each page is then read at each address with the site's own script files run, as
// a search engine that runs scripts reads it (a real browser: tests/e2e/built-in-address-309.spec.ts).
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';

Deno.env.set('NETLIFY_AUTH_TOKEN', 'nf-test');
Deno.env.delete('RESEND_API_KEY');
Deno.env.delete('OPS_ALERT_EMAIL');
const db = installFakePostgrest();
const pg = globalThis.fetch;
const restoreClock = pinClock('2026-12-21T18:00:00Z', { ticking: true });

let pass = 0, fail = 0; const failed = [];
const ok = (n, c, note = '') => { if (c) { pass++; console.log('PASS ', n); } else { fail++; failed.push(n); console.log('FAIL ', n, note); } };
const quiet = async (fn) => { const e = console.error, w = console.warn, l = console.log; console.error = () => {}; console.warn = () => {}; console.log = () => {}; try { return await fn(); } finally { console.error = e; console.warn = w; console.log = l; } };

const hex = (k, i) => `${k}${i.toString(16).padStart(7, '0')}-0000-4000-8000-000000000000`;
const SITE = hex('a', 1), MEDIA = hex('b', 1), OFFER = hex('c', 1), LOC = hex('f', 1);
const BUILT_IN = 'presence-a00000010000.netlify.app', DOMAIN = 'bakery.example';

// ── the host and the photo store, stand-ins that keep what was sent ──
const sha1 = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const enc = new TextEncoder(), dec = new TextDecoder();
let nf;
const resetHost = () => { nf = { has: new Map(), deploys: [], live: null, nextId: 1 }; };
resetHost();
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = (init.method || 'GET').toUpperCase();
  if (u.hostname === 'api.netlify.com') {
    const p = u.pathname.replace('/api/v1', '');
    if (method === 'GET' && /^\/sites\/[^/]+$/.test(p)) return json({ id: 'nf1', name: BUILT_IN.split('.')[0], default_domain: BUILT_IN, custom_domain: siteRow().custom_domain, domain_aliases: [], state: 'current', published_deploy: nf.live ? { id: nf.live } : null });
    if (method === 'POST' && /^\/sites\/[^/]+\/deploys$/.test(p)) {
      const b = JSON.parse(init.body); const id = `dep${nf.nextId++}`;
      nf.deploys.push({ id, files: b.files });
      return json({ id, required: [...new Set(Object.values(b.files))].filter((d) => !nf.has.has(d)) });
    }
    if (method === 'PUT' && /^\/deploys\/[^/]+\/files\//.test(p)) { const bytes = new Uint8Array(await new Response(init.body).arrayBuffer()); nf.has.set(await sha1(bytes), bytes); return json({}); }
    if (method === 'GET' && /^\/deploys\/[^/]+$/.test(p)) { const id = p.split('/').pop(); nf.live = id; return json({ id, state: 'ready' }); }
    return json({}, 404);
  }
  if (u.pathname.startsWith('/storage/v1/render/image/') || u.pathname.startsWith('/storage/v1/object/authenticated/')) return new Response(enc.encode(`img:${u.pathname}:${u.searchParams.get('width')}`), { status: 200 });
  return pg(url, init);
};
// the live files: what the newest deploy holds, as the host has it
const liveFiles = () => { const d = nf.deploys.at(-1); return Object.fromEntries(Object.entries(d ? d.files : {}).map(([p, sha]) => [p.replace(/^\//, ''), dec.decode(nf.has.get(sha))])); };

const P = '../../supabase/functions/presence';
const { handlePublish, republishForAddress } = await import(`${P}/routes/publish.ts`);
const { TEMPLATES } = await import('./full_fixture.mjs');

const site = { id: SITE, client_id: 'client-a', status: 'ready', last_published_at: null, template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: 'nf1', edition: 'presence' };
const hours = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => ({ day, closed: day === 'sun', intervals: day === 'sun' ? [] : [{ open: '09:00', close: '17:00' }] }));
function seed(over = {}, settings = {}) {
  resetHost();
  db.reset({
    presence_sites: [{ ...site, offline_at: null, next_window_at: null, ...over }],
    presence_identity: [{ site_id: SITE, business_name: 'Sample Cafe', tagline: 'Good food', description: 'A neighbourhood cafe.', phone: '555-0100', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
    presence_locations: [{ id: LOC, site_id: SITE, address_line1: '1 Main St', city: 'Town', region: 'CA', postal_code: '90000', country: 'US', timezone: 'America/Los_Angeles', hours, holiday_exceptions: [], temporarily_closed: false, created_at: '2026-01-01T00:00:00Z' }],
    presence_offerings: [{ id: OFFER, site_id: SITE, name: 'Dish', category: 'Mains', description: '', price_text: '$9', media_id: MEDIA, is_visible: true, sort_order: 0, deleted_at: null, created_at: '2026-01-01T00:00:00Z' }],
    presence_testimonials: [], presence_faqs: [], presence_redirects: [], presence_dev_customizations: [], presence_reviews: [], presence_posts: [],
    presence_media: [{ id: MEDIA, site_id: SITE, storage_path: `presence-media/${SITE}/photo.jpg`, alt_text: 'A plate', mime: 'image/jpeg', width: 1600, height: 1000, focal_x: null, focal_y: null, deleted_at: null }],
    presence_settings: [{ site_id: SITE, category_order: [], nav: null, blocks: [], pages: [], ...settings }],
    presence_content_library: [],
    presence_publishes: [], presence_snapshots: [], presence_change_events: [], presence_page_locks: [], presence_plan_notices: [],
  });
}
const OWNER = { kind: 'client', userId: 'u1', email: 'owner@example.com' };
const siteRow = () => (db.tables.presence_sites || [])[0] || { custom_domain: null };
const publish = (over = {}) => quiet(async () => { const r = await handlePublish(null, { ...siteRow(), ...over }, OWNER, {}); return { status: r.status, body: await r.json() }; });
const again = () => quiet(() => republishForAddress(SITE, OWNER));

/** One page as a search engine that runs scripts leaves it: the published file, then the site's own script files, read
 *  at this address. A script that wants a whole browser (the menu's, the gallery's) stops by itself, as it would there. */
function readAt(host, path, files) {
  const at = new URL(`https://${host}/${path.replace(/index\.html$/, '')}`);
  const html = files[path];
  const robots = [...html.matchAll(/<meta name="robots" content="([^"]*)">/g)].map((m) => ({ name: 'robots', content: m[1] }));
  const document = {
    head: { appendChild: (n) => { if (n && n.name === 'robots') robots.push(n); return n; } },
    createElement: () => ({}),
    querySelectorAll: (q) => (/meta\[name="?robots"?\]/.test(q) ? robots : []),
    querySelector: (q) => (/meta\[name="?robots"?\]/.test(q) ? robots[0] || null : null),
  };
  for (const m of html.matchAll(/<script src="\/([^"]+)"[^>]*><\/script>/g)) {
    try { new Function('document', 'location', 'window', files[m[1]])(document, at, { document, location: at }); } catch { /* wants a real browser */ }
  }
  const named = /<link rel="canonical" href="([^"]*)">/.exec(html);
  return { hidden: robots.some((r) => /noindex/i.test(r.content)), tags: robots.length, real: named ? new URL(named[1], at).href : null, at: at.href };
}
// the pages a site keeps out of search whatever its address (its own search page, Thank you, Not sent) aren't this item's
const KEPT_OUT = ['search/index.html', 'thanks/index.html', 'not-sent/index.html', '404.html'];
const openPages = (files) => Object.keys(files).filter((f) => f.endsWith('.html') && !KEPT_OUT.includes(f));
const everyPage = (host, files, test) => { const bad = openPages(files).filter((f) => !test(readAt(host, f, files), f)); return { all: openPages(files).length > 4 && !bad.length, bad: bad.join(', ') }; };

// ═══ 1. no domain of its own: the pages at the built-in address ask to be left out ═══
seed();
{
  const r = await publish();
  ok('set-up: a site with no domain publishes', r.status === 200 && r.body.data.status === 'live', JSON.stringify(r.body).slice(0, 200));
  const f = liveFiles();
  const out = everyPage(BUILT_IN, f, (p) => p.hidden);
  ok('1.1: at the built-in address every page asks search engines to leave it out', out.all, out.bad);
  ok('1.2: …once, on the pages that already do by themselves too', KEPT_OUT.filter((k) => f[k]).every((k) => readAt(BUILT_IN, k, f).tags <= 1));
  ok('1.3: nothing in the files says it: no page is drawn with it, and no header sends it', openPages(f).every((k) => !/noindex/i.test(f[k])) && !/robots/i.test(f._headers), f._headers);
  ok('1.4: robots.txt leaves the pages open to be read (a page that can’t be read can’t say noindex) and offers no sitemap', /^User-agent: \*\nAllow: \/\n/.test(f['robots.txt']) && !/^Disallow: \/$/m.test(f['robots.txt']) && !/sitemap/i.test(f['robots.txt']), f['robots.txt']);
  const real = everyPage(BUILT_IN, f, (p) => p.real === p.at);
  ok('1.5: each page still names itself as the original', real.all, real.bad);
  ok('1.6: the script that does it is the site’s own file, never one written into the page (the site’s content rule)', !Object.values(f).some((v) => /<script>[^<]*noindex/i.test(v)));
}

// ═══ 2. the trap: the very same files, read on a domain connected after they were published ═══
{
  const f = liveFiles();
  for (const host of [DOMAIN, `www.${DOMAIN}`]) {
    const open = everyPage(host, f, (p) => !p.hidden);
    ok(`2.1: published before the domain was connected, read at ${host}: no page says noindex`, open.all, open.bad);
    const real = everyPage(host, f, (p) => p.real === p.at);
    ok(`2.2: …and none sends Google to the built-in address, which asks to be left out: each names ${host} as the original`, real.all, real.bad);
  }
  const others = [`6a4b--${BUILT_IN}`, 'presence-a00000010000.sites.studio.example', 'presence-bbbbbbbbbbbb.netlify.app', `${BUILT_IN}.example`, 'localhost'];
  const left = others.filter((h) => !everyPage(h, f, (p) => !p.hidden).all);
  ok('2.3: any address but exactly this site’s own built-in one is left as it is (a preview, the studio’s name for it, another site’s)', !left.length, left.join(', '));
}

// ═══ 3. the domain connected: the site goes up again with it, and nothing asks to be left out anywhere ═══
{
  siteRow().custom_domain = DOMAIN;
  const r = await again();
  const f = liveFiles();
  ok('3.1: it goes up again with the domain', r.status === 'live', JSON.stringify(r));
  const hosts = [DOMAIN, `www.${DOMAIN}`, BUILT_IN];
  ok('3.2: no page says noindex: not on the domain, not on www, not at the built-in address (it names the domain instead)', hosts.every((h) => everyPage(h, f, (p) => !p.hidden && p.real.startsWith(`https://${DOMAIN}/`)).all));
  ok('3.3: the sitemap is offered, at the domain', f['robots.txt'].includes(`Sitemap: https://${DOMAIN}/sitemap.xml`));
  ok('3.4: nothing that could say noindex is left in a page’s scripts', !openPages(f).some((k) => [...f[k].matchAll(/<script src="\/([^"]+)"/g)].some((m) => /noindex/i.test(f[m[1]] || ''))));
  // Builder item 309, the other half: the built-in address isn't forwarded to the domain. The domain check compares the
  // page at the domain with the page there (lib/domain_health.ts domainTruth), so a forward would compare the domain with
  // itself and call a parking page "your latest site"; and a forward is a fixed file, so it would outlive a dead domain.
  ok('3.5: no rule forwards the built-in address, which the domain check reads', !f._redirects.includes(BUILT_IN));
}

// ═══ 4. the domain removed: back at the built-in address, and out of search again ═══
{
  siteRow().custom_domain = null;
  const r = await again();
  const f = liveFiles();
  ok('4.1: with the domain gone it goes up again, asking to be left out', r.status === 'live' && everyPage(BUILT_IN, f, (p) => p.hidden).all && !/sitemap/i.test(f['robots.txt']), JSON.stringify(r));
}

// ═══ 5. not known whether there is a domain: open to Google, as before ═══
{
  seed();
  const r = await publish({ custom_domain: undefined });
  const f = liveFiles();
  ok('5.1: a site whose domain couldn’t be told is left open, with its sitemap', r.status === 200 && everyPage(BUILT_IN, f, (p) => !p.hidden).all && f['robots.txt'].includes('Sitemap: '), f['robots.txt']);
}

// ═══ 6. every template ═══
{
  const bad = [];
  for (const slug of TEMPLATES) {
    seed({ template_slug: slug });
    const r = await publish();
    const f = liveFiles();
    if (r.status !== 200 || !everyPage(BUILT_IN, f, (p) => p.hidden && p.real === p.at).all || !everyPage(DOMAIN, f, (p) => !p.hidden && p.real === p.at).all || /sitemap/i.test(f['robots.txt'])) bad.push(slug);
  }
  ok('6.1: every template: out of search at the built-in address, open on a domain, no sitemap offered', TEMPLATES.length > 6 && !bad.length, bad.join(', '));
}

// ═══ 7. the owner's own hides stay as they are, on a domain and off one ═══
{
  seed({ custom_domain: DOMAIN }, { search_hidden: true });
  await publish();
  let f = liveFiles();
  ok('7.1: "Hide from search" still hides every page on the domain, in the page itself', openPages(f).every((k) => /<meta name="robots" content="noindex">/.test(f[k])));
  seed({ custom_domain: DOMAIN }, { pages_noindex: ['about'] });
  await publish();
  f = liveFiles();
  ok('7.2: one page kept off Google stays off, and only that one', readAt(DOMAIN, 'about/index.html', f).hidden && !readAt(DOMAIN, 'index.html', f).hidden && !readAt(DOMAIN, 'contact/index.html', f).hidden);
  seed({}, { search_hidden: true, ai_crawlers: false });
  await publish();
  f = liveFiles();
  ok('7.3: with no domain they hold too: hidden by the owner is still in the page, and AI assistants are still asked to stay out', openPages(f).every((k) => (f[k].match(/noindex/g) || []).length === 1) && /User-agent: gptbot/.test(f['robots.txt']) && !/sitemap/i.test(f['robots.txt']), f['robots.txt'].slice(0, 200));
}

// ═══ 8. the domain check: pages that went up before the domain say so ═══
{
  const H = await import(`${P}/lib/domain_health.ts`);
  const names = [{ name: DOMAIN, points: true, leftovers: [] }];
  const base = { domain: DOMAIN, names, padlockOn: true, padlockNames: [DOMAIN], serving: 'latest' };
  seed();
  await publish();
  const home = liveFiles()['index.html'];
  const line = H.domainChecklist({ ...base, canonical: H.canonicalOf(home) }).find((l) => l.key === 'address');
  ok('8.1: a domain showing pages that went up without it isn’t "live" yet, and the line says what finishes it', !!line && !line.ok && line.words === `Your pages went up before ${DOMAIN} was connected. Publish again and they give Google ${DOMAIN} as their address`, JSON.stringify(line));
  siteRow().custom_domain = DOMAIN;
  await again();
  const after = H.domainChecklist({ ...base, canonical: H.canonicalOf(liveFiles()['index.html']) }).find((l) => l.key === 'address');
  ok('8.2: once they are up with the domain, the line passes', !!after && after.ok, JSON.stringify(after));
}

// ═══ 9. what the app says: Google starts once their own domain is connected ═══
const WAITS = 'Google starts once your own domain is connected.';
{
  const { handleCoachJourney } = await import(`${P}/routes/coach.ts`);
  const step = async (over) => { const r = await handleCoachJourney({ ...siteRow(), ...over }, {}); return (await r.json()).data.milestones.find((m) => m.key === 'indexed'); };
  // a code in the settings, and in the version that is live
  const world = (custom_domain) => {
    seed({ custom_domain, status: 'live', last_published_at: '2026-12-01T10:00:00Z', created_at: '2026-11-01T00:00:00Z' }, { google_site_verification: 'code-1' });
    db.tables.presence_publishes = [{ id: hex('9', 1), site_id: SITE, status: 'live', snapshot_id: hex('9', 2), created_at: '2026-12-01T09:59:00Z', completed_at: '2026-12-01T10:00:00Z' }];
    db.tables.presence_snapshots = [{ id: hex('9', 2), site_id: SITE, v: { google: 'code-1' }, content: { settings: { verification: { google: 'code-1' } } } }];
  };
  world(null);
  const waits = await step();
  ok('9.1: set-up steps: with no domain "Findable on search" isn’t done, code or no code, and says when Google starts', waits.achieved === false && waits.at === null && waits.note === WAITS, JSON.stringify(waits));
  world(DOMAIN);
  const done = await step();
  ok('9.2: …with their own domain it is, as before', done.achieved === true && done.note === 'Search engines can see your site.', JSON.stringify(done));
  world(null);
  const watched = await step({ edition: 'monitor' });
  ok('9.3: a site hosted somewhere else is never told to wait for a domain here', watched.note !== WAITS && watched.achieved === true, JSON.stringify(watched));
  const unknown = await step({ custom_domain: undefined });
  ok('9.4: not known: said as before', unknown.achieved === true, JSON.stringify(unknown));
}
{
  const { buildWebsiteHealth } = await import(`${P}/lib/website_health.ts`);
  const input = (over) => ({ now: '2026-12-21T18:00:00Z', site_status: 'live', has_unpublished_changes: false, publish_failed: false, last_published_at: '2026-12-01T10:00:00Z', missing_count: 0, missing_href: null, scheduled: false,
    launch: [{ step: 'Website published', state: 'done' }, { step: 'Search indexing requested', state: 'todo' }], connections: [], contact_form_working: false, versions_saved: true, domain: null, ...over });
  const line = (h) => h.categories.flatMap((c) => c.checks).find((c) => /search/i.test(c.title));
  const waits = line(buildWebsiteHealth(input({ waits_for_domain: true })));
  ok('9.5: Website health: not listed yet, because Google starts with the domain; the way there is the domain, and it isn’t a fault', waits.title === 'Not listed on search yet' && waits.why === WAITS && waits.state === 'off' && waits.action_label === 'Connect a domain', JSON.stringify(waits));
  const own = line(buildWebsiteHealth(input({ domain: DOMAIN, waits_for_domain: false })));
  ok('9.6: …with a domain, the words are as before', own.state === 'attention' && own.why === 'Asking search engines to list you helps new customers find you.', JSON.stringify(own));
}
{
  const { searchTasks } = await import(`${P}/lib/search_tools.ts`);
  const facts = { edition: 'presence', live: true, customDomain: false, hidden: false, console: false, listing: false, title: true, description: true, llms: true, followed: 0, issues: [], review: [] };
  const at = (f) => Object.fromEntries(searchTasks(f).map((t) => [t.key, t]));
  ok('9.7: the Google tab’s list: a domain is what Google waits for, not a nicety', at(facts).domain.sub === WAITS && !at(facts).domain.done, JSON.stringify(at(facts).domain));
  const draft = at({ ...facts, live: false });
  ok('9.8: …and before the first publish, publishing alone isn’t said to be enough', draft.publish.title === 'Publish your site' && draft.publish.sub === 'Google starts once the site is live and your own domain is connected.', JSON.stringify(draft.publish));
  const own = at({ ...facts, live: false, customDomain: true });
  ok('9.9: …with a domain connected, publishing is the one thing left, as before', own.publish.title === 'Publish your site so Google can find it' && own.publish.sub === 'Nothing is on Google until the site is live.' && own.domain.done);
  const { siteLeft } = await import(`${P}/lib/site_left.ts`);
  const row = siteLeft({ blockers: [], warnings: [], published: true, customDomain: null, google: null, logo: true, cover: 'photo', offerings: 3, monitor: false }).rows.find((r) => r.key === 'domain');
  ok('9.10: Set up your site says it on the domain’s own row', row.why === 'A name of their own, like yourbusiness.com, in place of the built-in address. Google starts once it is connected.', JSON.stringify(row));
}
{
  const { handleVisibility } = await import(`${P}/routes/visibility.ts`);
  const { handleSearchHealth } = await import(`${P}/routes/search.ts`);
  const says = async (over) => { const r = { ...siteRow(), ...over }; const [v, h] = await quiet(() => Promise.all([handleVisibility(r, {}), handleSearchHealth(r, {})])); return [(await v.json()).data.waits_for_domain, (await h.json()).data.waits_for_domain]; };
  seed({ status: 'live', last_published_at: '2026-12-01T10:00:00Z' });
  ok('9.11: the Google view is told, by both reads it draws from', (await says({})).join() === 'true,true', JSON.stringify(await says({})));
  ok('9.12: …and told no with a domain, for a site hosted elsewhere, and when it isn’t known', [await says({ custom_domain: DOMAIN }), await says({ edition: 'monitor' }), await says({ custom_domain: undefined })].every((x) => x.join() === 'false,false'));
}
{
  // the once-only tip about Google's reports: "Your site is live and Google can find it"
  const { runLifecycleSweep } = await import(`${P}/commerce/lifecycle.ts`);
  const tips = async (custom_domain) => {
    seed({ custom_domain, status: 'live', last_published_at: '2026-12-01T10:00:00Z' });
    db.tables.presence_entitlements = [{ client_id: 'client-a', product: 'presence', status: 'active', trial_ends_at: null, stripe_subscription_id: null, updated_at: '2026-12-01T00:00:00Z', grace_until: null, note: null, last_swept_at: null }];
    await quiet(() => runLifecycleSweep(5));
    return (db.tables.presence_plan_notices || []).filter((n) => n.kind === 'search_setup').length;
  };
  ok('9.13: "Google can find it" isn’t said to a site still waiting for its domain, and is once it has one', await tips(null) === 0 && await tips(DOMAIN) === 1);
}
{
  const { addressWaiting } = await import(`${P}/routes/room.ts`);
  seed({ custom_domain: DOMAIN, status: 'live', last_published_at: '2026-12-01T10:00:00Z' });
  db.tables.presence_publishes = [{ id: hex('9', 1), site_id: SITE, status: 'live', created_at: '2026-12-01T10:00:00Z' }];
  db.tables.presence_change_events = [{ id: hex('9', 3), site_id: SITE, entity_type: 'domain', action: 'delete', summary: `Removed domain ${DOMAIN}`, created_at: '2026-12-20T10:00:00Z' }];
  const has = await addressWaiting({ ...siteRow() }), gone = await addressWaiting({ ...siteRow(), custom_domain: null });
  ok('9.14: a domain taken off that hasn’t gone up yet: Publish says what it brings, never that Google gets the built-in address', gone.sentence === 'Every page asks search engines to wait until a domain of your own is connected.' && has.sentence === `Every page gives Google ${DOMAIN} as its address.`, JSON.stringify([gone, has]));
}

// ═══ 10. the hand-over pack: a leaving client puts these pages on a domain of their own, on another host ═══
{
  const { handleHandoverPack } = await import(`${P}/routes/handover_pack.ts`);
  const pack = async () => { const r = await quiet(() => handleHandoverPack(new Request('https://fn.test/handover/pack'), { ...siteRow() }, { kind: 'staff', userId: hex('7', 1), email: 'studio@studio.test', jwt: 'x', requestId: 't', scope: { site_id: SITE, name: 'Sample Cafe' } }, {})); return { status: r.status, zip: dec.decode(new Uint8Array(await r.arrayBuffer())) }; };
  seed();
  await publish();
  const none = await pack();
  ok('10.1: from a site with no domain, no page names the built-in address as its original, and nothing in it can say noindex for them', none.status === 200 && none.zip.includes('<link rel="canonical" href="/">') && !none.zip.includes(`rel="canonical" href="https://${BUILT_IN}`) && !none.zip.includes('no-domain-') && !/^Sitemap: /m.test(none.zip), `${none.status} ${(none.zip.match(/rel="canonical"[^>]*>/) || [''])[0]}`);
  siteRow().custom_domain = DOMAIN;
  await again();
  const own = await pack();
  ok('10.2: from a site on its own domain, as before', own.status === 200 && own.zip.includes(`<link rel="canonical" href="https://${DOMAIN}/">`) && own.zip.includes(`Sitemap: https://${DOMAIN}/sitemap.xml`), `${own.status}`);
}

restoreClock();
console.log(`\n════ BUILT-IN ADDRESS (item 309): ${pass}/${pass + fail} ${fail ? 'FAILED' : 'PASSED'} ════`);
if (fail) { console.log('failed:\n  ' + failed.join('\n  ')); Deno.exit(1); }
