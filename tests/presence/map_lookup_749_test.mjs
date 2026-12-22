// ── Builder item 749: finding the address behind the map (live checks, Dec 21) ──
//   deno run --allow-read --allow-env --allow-net tests/presence/map_lookup_749_test.mjs
//
// The map never drew on the live app: OpenStreetMap's address lookup answers our server with a 403. A US address
// is now looked up with the US Census Bureau's free lookup (no key, no account). OpenStreetMap's lookup is asked
// only outside the US, and its map is still what gets drawn. This holds: what is asked and what is sent; a match,
// no match, a refusal and a time-out, each kept as what it was; an address that fits two places draws no pin on a
// guess; the map's own pictures refused are kept as that; a site turned away is asked for again at its next preview;
// and the draft tells the editor why there is no map, in one plain line. Every answer is made up, in the shape the
// Census lookup gives (its documentation, February 2026), and so is every business.
import { installFakePostgrest } from './fake_pgrst.mjs';
import { pinClock } from './clock.mjs';
const restoreClock = pinClock('2026-12-21T20:00:00Z');   // the notes hold times of day
const db = installFakePostgrest({ unique: { presence_sales_templates: [['site_id', 'kind', 'name']] } });
const P = '../../supabase/functions/presence';
const M = await import(`${P}/lib/map_picture.ts`);
const K = await import(`${P}/lib/place_map.ts`);
const { encodePng } = await import(`${P}/lib/icon_png.ts`);
const { handlePreview } = await import(`${P}/routes/preview.ts`);
const { RESERVED_NAMES } = await import(`${P}/lib/reserved_store.ts`);

const results = [];
const ok = (n, p, note = '') => { results.push(!!p); console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${p || !note ? '' : ' — ' + note}`); };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const CENSUS = 'https://geocoding.geo.census.gov/', OSM = 'https://nominatim.openstreetmap.org/', TILES = 'https://tile.openstreetmap.org/';
const place = (x, y, zip = '91502', pre = 'E') => ({ coordinates: { x, y }, addressComponents: { zip, streetName: 'OLIVE', preDirection: pre, city: 'BURBANK', state: 'CA', suffixType: 'AVE' }, matchedAddress: `123 ${pre} OLIVE AVE, BURBANK, CA, ${zip}` });
const answer = (...addressMatches) => json({ result: { input: { address: { address: 'x' }, benchmark: { id: '4', benchmarkName: 'Public_AR_Current' } }, addressMatches } });
const ADDRESS = '123 E Olive Ave, Burbank, CA 91502', EAST = place(-118.3078, 34.1817), WEST = place(-118.3159, 34.174, '91502', 'W');
const find = (reply, address = ADDRESS, country = 'US') => M.findAddress(address, async () => reply(), country);

// ═══ A · what is asked, and what is sent ═══
{
  const asked = [];
  const got = await M.findAddress(ADDRESS, async (url, init = {}) => { asked.push({ url: new URL(String(url)), init }); return answer(EAST); }, 'US');
  ok('a US address is found by the Census Bureau’s lookup', got.lat === 34.1817 && got.lon === -118.3078, JSON.stringify(got));
  const { url, init } = asked[0] || {};
  ok('…asked once, of that lookup alone', asked.length === 1 && url.origin + '/' === CENSUS && url.pathname === '/geocoder/locations/onelineaddress', asked.map((a) => a.url.href).join(' '));
  ok('…sending the business’s public address and nothing else', !!url && [...url.searchParams.keys()].sort().join() === 'address,benchmark,format' && url.searchParams.get('address') === ADDRESS && url.searchParams.get('benchmark') === 'Public_AR_Current' && url.searchParams.get('format') === 'json'
    && (init.method || 'GET') === 'GET' && !init.body && Object.keys(init.headers || {}).sort().join() === 'Accept,User-Agent' && init.headers['User-Agent'] === 'StudioOS-Map/1.0', JSON.stringify([url?.search, init?.headers]));
  const hosts = async (country) => { const seen = []; await M.findAddress('123 Main St, Townsville', async (u) => { seen.push(String(u)); return String(u).startsWith(CENSUS) ? answer() : json([{ lat: '43.65', lon: '-79.38' }]); }, country); return seen; };
  const [ca, none, pr] = [await hosts('CA'), await hosts(''), await hosts('PR')];
  ok('outside the US, OpenStreetMap’s lookup is asked, for that country', ca.length === 1 && ca[0].startsWith(OSM) && /[?&]countrycodes=ca&/.test(ca[0]), ca.join(' '));
  ok('…and never for a US address, one with no country named, or one in Puerto Rico', [none, pr].every((s) => s.length === 1 && s[0].startsWith(CENSUS)), JSON.stringify([none, pr]));
}

// ═══ B · each answer, kept as what it was ═══
{
  const why = async (reply, ...rest) => (await find(reply, ...rest)).error;
  ok('no match is “not found”', (await why(() => answer())) === 'not_found');
  ok('a refusal is kept with its number', (await why(() => new Response('Forbidden', { status: 403 }))) === 'lookup_403' && (await why(() => new Response('', { status: 429 }))) === 'lookup_429' && (await why(() => new Response('', { status: 500 }))) === 'lookup_500');
  ok('an address it can’t read (it answers 400 to a very long one) is “not found”: asking again wouldn’t help', (await why(() => json({ errors: ['too long'] }, 400))) === 'not_found' && (await why(() => new Response('', { status: 400 }), '1 High St', 'GB')) === 'lookup_400');
  ok('an answer it can’t make sense of is a failed lookup, never “not found”', (await why(() => new Response('<html>', { status: 200 }))) === 'lookup_failed' && (await why(() => json({ result: null }))) === 'lookup_failed' && (await why(() => answer({ matchedAddress: 'x' }))) === 'lookup_failed');
  // no answer: given up at our limit
  const real = AbortSignal.timeout, limits = [];
  AbortSignal.timeout = (ms) => { limits.push(ms); return real.call(AbortSignal, 20); };
  const slow = await M.findAddress(ADDRESS, (_u, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(init.signal.reason))), 'US');
  AbortSignal.timeout = real;
  ok('no answer in 8 seconds is given up, as a failed lookup', slow.error === 'lookup_failed' && limits.join() === '8000', JSON.stringify([slow, limits]));
}

// ═══ C · an address that fits two places ═══
{
  const both = await find(() => answer(EAST, WEST), '123 Olive Ave, Burbank, CA 91502');
  ok('with no East or West the lookup gives both, a mile apart: no pin on a guess', both.error === 'several', JSON.stringify(both));
  const twice = await find(() => answer(EAST, place(-118.3079, 34.1818)));
  ok('the same place listed twice is one place', twice.lat === 34.1817, JSON.stringify(twice));
  const zip = await find(() => answer(place(-118.3159, 34.174, '91506', 'W'), EAST), '123 Olive Ave, Burbank, CA 91502-1234');
  ok('the ZIP code picks the one it is in', zip.lat === 34.1817, JSON.stringify(zip));
  const other = await find(() => answer(place(-118.3078, 34.1817, '91501')));
  ok('…and a ZIP code typed wrong still finds the only place there is', other.lat === 34.1817, JSON.stringify(other));
}

// ═══ C2 · an answer for another address is no answer ═══
{
  // the lookup gives the nearest thing it knows, and doesn't say so: real answers, Dec 21 (public buildings)
  const match = (matchedAddress, c, x = -118.2455, y = 34.0516) => ({ coordinates: { x, y }, addressComponents: { preDirection: '', suffixDirection: '', ...c }, matchedAddress });
  const spring = match('200 S SPRING ST, LOS ANGELES, CA, 90012', { zip: '90012', city: 'LOS ANGELES', state: 'CA', preDirection: 'S' });
  ok('200 N Spring St answered with 200 S Spring St, 300 metres off, is “not found”: no pin on the wrong door', (await find(() => answer(spring), '200 N Spring St, Los Angeles, CA 90012')).error === 'not_found' && (await find(() => answer(spring), '200 North Spring Street, Los Angeles, CA 90012')).error === 'not_found');
  ok('…and the same place asked for as South, S. or with no direction is found', (await Promise.all(['200 South Spring St', '200 S. Spring St.', '200 Spring St'].map((a) => find(() => answer(spring), `${a}, Los Angeles, CA 90012`)))).every((r) => r.lat === 34.0516));
  const library = match('630 W 5TH ST, LOS ANGELES, CA, 90012', { zip: '90012', city: 'LOS ANGELES', state: 'CA', preDirection: 'W' });
  ok('a ZIP code of a building’s own, in the right town, is fine', (await find(() => answer(library), '630 W 5th St, Los Angeles, CA 90071')).lat === 34.0516);
  const said = (address, m) => M.sameAddress(m, address);
  ok('a building’s name or a suite before the street changes nothing', said('City Hall, 200 S Spring St, Suite 5, Los Angeles, CA 90012', spring) && !said('City Hall, 200 N Spring St, Los Angeles, CA 90012', spring));
  ok('another house number, another state, or another town and ZIP code is another address', !said('210 S Spring St, Los Angeles, CA 90012', spring) && !said('200 S Spring St, Los Angeles, NV 90012', spring) && !said('200 S Spring St, Glendale, CA 91204', spring) && said('200 S Spring St, Downtown, CA 90012', spring));
  const nw = match('901 G ST NW, WASHINGTON, DC, 20001', { zip: '20001', city: 'WASHINGTON', state: 'DC', suffixDirection: 'NW' });
  ok('a direction after the street counts the same way (901 G St NW)', said('901 G St NW, Washington, DC 20001', nw) && said('901 G Street Northwest, Washington, DC 20001', nw) && !said('901 G St SE, Washington, DC 20001', nw));
  // eight more public buildings, as the lookup really answered on Dec 21: each is the address asked for
  const REAL = [['400 S State St, Chicago, IL 60605', '400 S STATE ST, CHICAGO, IL, 60605', 'S'], ['476 5th Ave, New York, NY 10018', '476 5TH AVE, NEW YORK, NY, 10018', ''], ['1000 4th Ave, Seattle, WA 98104', '1000 4TH AVE, SEATTLE, WA, 98104', ''], ['710 W Cesar Chavez St, Austin, TX 78701', '710 W CESAR CHAVEZ ST, AUSTIN, TX, 78701', 'W'],
    ['100 N Garfield Ave, Pasadena, CA 91101', '100 N GARFIELD AVE, PASADENA, CA, 91101', 'N'], ['613 E Broadway, Glendale, CA 91206', '613 E BROADWAY, GLENDALE, CA, 91206', 'E'], ['1685 Main St, Santa Monica, CA 90401', '1685 MAIN ST, SANTA MONICA, CA, 90401', ''], ['377 W Line St, Bishop, CA 93514', '377 W LINE ST, BISHOP, CA, 93514', 'W']];
  const no = REAL.filter(([asked, matched, preDirection]) => { const [, city, state, zip] = matched.split(', '); return !said(asked, match(matched, { zip, city, state, preDirection })); });
  ok('eight public buildings across the country, as the lookup really answered, are each taken as what was asked', !no.length, no.join(' | '));
  ok('a street named for a direction isn’t taken for one', said('5 West End Ave, New York, NY 10023', match('5 WEST END AVE, NEW YORK, NY, 10023', { zip: '10023', city: 'NEW YORK', state: 'NY' })) && said('100 W North Ave, Chicago, IL 60610', match('100 W NORTH AVE, CHICAGO, IL, 60610', { zip: '60610', city: 'CHICAGO', state: 'IL', preDirection: 'W' })));
}

// ═══ D · the address guard, on every ask ═══
{
  const realFetch = globalThis.fetch, dns = Deno.resolveDns, went = [];
  const names = (value) => Object.defineProperty(Deno, 'resolveDns', { configurable: true, value });
  names(async (host, type) => { went.push(`dns ${host}`); return type === 'A' ? ['203.0.113.9'] : []; });
  globalThis.fetch = async (url) => { went.push(String(url)); return new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }); };
  const turned = await M.findAddress(ADDRESS, undefined, 'US');
  // a name check that never answers is given up at the same limit, and nothing is asked
  const limit = AbortSignal.timeout, before = went.length;
  AbortSignal.timeout = () => limit.call(AbortSignal, 20);
  names(() => new Promise(() => {}));
  const stuck = await M.findAddress(ADDRESS, undefined, 'US');
  AbortSignal.timeout = limit;
  globalThis.fetch = realFetch; names(dns);
  ok('a lookup sent on to an inside address is refused before it is asked', turned.error === 'lookup_failed' && went.filter((w) => w.startsWith('http')).length === 1 && went.some((w) => w === 'dns geocoding.geo.census.gov'), JSON.stringify([turned, went]));
  ok('…and the limit covers the guard’s own name check, so a stuck one is a failed lookup', stuck.error === 'lookup_failed' && went.length === before, JSON.stringify([stuck, went.slice(before)]));
}

// ═══ E · the map's own pictures ═══
const tile = await encodePng(256, 256, new Uint8Array(256 * 256 * 4).fill(230));
const world = ({ lookup = () => answer(EAST), tiles = () => new Response(tile, { status: 200 }) } = {}) => {
  const asked = { lookups: 0, tiles: 0, osm: 0 };
  const fetcher = async (url, init) => { const u = String(url); if (u.startsWith(CENSUS)) { asked.lookups++; return lookup(init); } if (u.startsWith(TILES)) { asked.tiles++; return tiles(asked.tiles); } if (u.startsWith(OSM)) asked.osm++; throw new Error('no such place: ' + u); };
  return { asked, fetcher };
};
{
  const good = world(), made = await M.drawPlaceMap(ADDRESS, good.fetcher, 'US');
  ok('the map is drawn around the place the Census lookup found, from OpenStreetMap’s own pictures', made.png?.length > 0 && made.lat === 34.1817 && good.asked.lookups === 1 && good.asked.osm === 0 && good.asked.tiles >= 6, JSON.stringify([made.error, good.asked]));
  const no = world({ tiles: () => new Response('Access blocked', { status: 403 }) }), refused = await M.drawPlaceMap(ADDRESS, no.fetcher, 'US');
  ok('OpenStreetMap refusing the map’s pictures is kept the same way, and it isn’t asked for the rest', refused.error === 'tiles_403' && no.asked.tiles === 3, JSON.stringify([refused, no.asked]));
  const silent = await M.drawPlaceMap(ADDRESS, world({ tiles: () => { throw new DOMException('Signal timed out.', 'TimeoutError'); } }).fetcher, 'US');
  ok('…no answer for one is “tiles_failed”, and one that isn’t a picture “tiles”', silent.error === 'tiles_failed' && (await M.drawPlaceMap(ADDRESS, world({ tiles: () => new Response('<html>', { status: 200 }) }).fetcher, 'US')).error === 'tiles', JSON.stringify(silent));
}

// ═══ F · when it is asked for again ═══
const NOW = Date.parse('2026-12-21T20:00:00Z'), MIN = 60_000;
{
  const due = (note, minutes) => K.placeMapDue({ address: ADDRESS, failed_at: '2026-12-21T20:00:00Z', ...note }, ADDRESS, NOW + minutes * MIN);
  ok('a site turned away (lookup_403) is asked for again at its next preview, without waiting', due({ reason: 'lookup_403' }, 0));
  ok('…turned away twice in a row, each hour, so a lookup that refuses us isn’t asked at every preview', !due({ reason: 'lookup_403', tries: 2 }, 59) && due({ reason: 'lookup_403', tries: 2 }, 60));
  ok('any other refusal, no answer, or the map’s pictures refused: after an hour', ['lookup_429', 'lookup_failed', 'tiles_403', 'tiles_failed'].every((reason) => !due({ reason }, 59) && due({ reason }, 60)));
  ok('an address nobody can find, or that fits two places, waits a day, or until it changes', ['not_found', 'several', 'tiles', 'files'].every((reason) => !due({ reason }, 23 * 60) && due({ reason }, 24 * 60)) && K.placeMapDue({ address: ADDRESS, failed_at: '2026-12-21T20:00:00Z', reason: 'several' }, '123 W Olive Ave, Burbank, CA 91502', NOW));
}

// ═══ G · a site with a refused note, at its next previews ═══
const SITE = 'abab2222-2222-4333-8444-555566667777';
const LOC = { id: 'l1', site_id: SITE, address_line1: '123 E Olive Ave', address_line2: '', city: 'Burbank', region: 'CA', postal_code: '91502', country: 'US', phone: '', timezone: 'America/Los_Angeles', hours: [], holiday_exceptions: [], created_at: '2026-01-01T00:00:00Z' };
const site = { id: SITE, client_id: 'c1', status: 'draft', template_slug: 'restaurant-classic', template_version: '1.0.0', custom_domain: null, netlify_site_id: null, edition: 'presence' };
const reset = (note, loc = LOC, media = []) => db.reset({
  presence_sites: [{ ...site }], presence_locations: loc ? [{ ...loc }] : [], presence_media: media,
  presence_identity: [{ site_id: SITE, business_name: 'Bread & Butter', tagline: 'Baked each morning', description: '', phone: '', email: '', story: '', service_area: '', booking_url: '', ordering_url: '', social: {}, seo_title: '', seo_description: '' }],
  presence_settings: [{ site_id: SITE, blocks: [{ type: 'map' }], pages: [], nav: [] }],
  presence_offerings: [], presence_testimonials: [], presence_faqs: [], presence_posts: [], presence_redirects: [], presence_reviews: [], presence_dev_customizations: [], presence_snapshots: [], presence_publishes: [],
  presence_sales_templates: note ? [{ id: 't1', site_id: SITE, kind: 'proposal', name: RESERVED_NAMES.placeMap, title: '', body: JSON.stringify(note), updated_at: '2026-12-21T20:00:00Z', created_at: '2026-12-21T20:00:00Z' }] : [],
});
const noteNow = () => { const row = (db.tables.presence_sales_templates || []).find((x) => x.name === RESERVED_NAMES.placeMap && !x.deleted_at); return row ? JSON.parse(row.body) : null; };
{
  const inner = globalThis.fetch;   // Files' own upload, answered here
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.includes('/upload/sign/')) return (init.method || 'GET').toUpperCase() === 'POST' ? json({ url: '/object/upload/sign/x?token=t' }) : new Response('{}', { status: 200 });
    return inner(url, init);
  };
  const REFUSED = { address: ADDRESS, failed_at: '2026-12-21T19:59:00Z', reason: 'lookup_403' };
  reset(REFUSED);
  const w = world();
  ok('a site refused a minute ago has its map at the next preview', (await K.ensurePlaceMap(SITE, NOW, w.fetcher)) === 'drawn' && !!noteNow()?.media_id && w.asked.osm === 0, JSON.stringify([noteNow(), w.asked]));
  reset(REFUSED);
  const still = world({ lookup: () => new Response('Forbidden', { status: 403 }) });
  const r1 = await K.ensurePlaceMap(SITE, NOW, still.fetcher), n1 = noteNow();
  const r2 = await K.ensurePlaceMap(SITE, NOW + 5 * MIN, still.fetcher);
  const r3 = await K.ensurePlaceMap(SITE, NOW + 61 * MIN, still.fetcher);
  ok('…refused again, it says so and waits the hour', r1 === 'failed' && n1.reason === 'lookup_403' && n1.tries === 2 && r2 === 'kept' && r3 === 'failed' && noteNow().tries === 3 && still.asked.lookups === 2, JSON.stringify([r1, n1, r2, r3, still.asked]));
  reset({ ...REFUSED, reason: 'tiles_403' });
  await K.ensurePlaceMap(SITE, NOW + 61 * MIN, still.fetcher);
  ok('…and a first refusal after another trouble counts as the first', noteNow().reason === 'lookup_403' && noteNow().tries === undefined, JSON.stringify(noteNow()));
  globalThis.fetch = inner;
}

// ═══ H · the draft tells the editor why there is no map ═══
{
  const page = async (path = '/') => (await handlePreview(new Request(`https://fn.test/functions/v1/presence/preview?version=draft&page=${encodeURIComponent(path)}`), { ...site }, {})).text();
  const said = (html) => { const m = /<meta name="dds-map" content="([^"]*)" data-line="([^"]*)">/.exec(html); return m ? { state: m[1], line: m[2].replace(/&#39;/g, '’') } : null; };
  const of = async (note, loc) => { reset(note && { address: ADDRESS, failed_at: '2026-12-21T19:59:00Z', ...note }, loc); return said(await page()); };
  const nf = await of({ reason: 'not_found' });
  ok('an address nobody can find: the draft says so in one plain line, with where to put it right', nf?.state === 'not_found' && nf.line === 'We couldn’t find your address on the map, so no map shows. Check it in Business details, or add your own picture to a Map section.', JSON.stringify(nf));
  const two = await of({ reason: 'several' });
  ok('one that fits two places says what to add', two?.state === 'several' && /Add North, South, East or West/.test(two.line), JSON.stringify(two));
  const refused = await of({ reason: 'lookup_403' }), pics = await of({ reason: 'tiles_403' });
  ok('a refusal says the map couldn’t be drawn and tries again by itself; the number is for us', refused?.state === 'lookup_403' && pics?.state === 'tiles_403' && [refused, pics].every((x) => x.line === 'We couldn’t draw the map of your address just now. It tries again by itself.'), JSON.stringify([refused, pics]));
  const first = await of(null), claimed = await of({ failed_at: undefined, drawing_at: '2026-12-21T19:59:50Z' }), moved = await of({ address: '9 Elm St, Burbank, CA 91502', reason: 'not_found' });
  ok('before it has been drawn, while it is, or just after the address changed: it is being drawn', [first, claimed, moved].every((x) => x?.state === 'drawing' && /is being drawn/.test(x.line)), JSON.stringify([first, claimed, moved]));
  const gone = await of({ failed_at: undefined, media_id: '7a7a7a7a-1111-4222-8333-444455556666' });
  ok('its picture deleted in Files: the line says so', gone?.state === 'deleted' && /Files/.test(gone.line), JSON.stringify(gone));
  ok('no address, or a business that goes to its customers: nothing to say', (await of(null, null)) === null && (await of({ reason: 'not_found' }, { ...LOC, goes_to_customers: true })) === null);
  // with its map drawn, and on a published page, there is nothing of it
  const MAP = '7a7a7a7a-1111-4222-8333-444455556666';
  reset({ address: ADDRESS, media_id: MAP }, LOC, [{ id: MAP, site_id: SITE, alt: 'Map', collection: 'map', storage_path: 'x/map.png', mime: 'image/png', width: 768, height: 432, variants: {}, content_hash: 'abc', deleted_at: null, created_at: '2026-12-21T20:00:00Z' }]);
  const drawn = await page();
  ok('with its map drawn the draft shows it, and says nothing', /class="[^"]*block-map/.test(drawn) && drawn.includes('OpenStreetMap</a> contributors') && said(drawn) === null, drawn.slice(0, 300));
  ok('every line is short and plain: one or two sentences, no number or code in it', ['not_found', 'several', 'lookup_403', 'tiles_403', 'files'].every((reason) => { const l = K.placeMapWhy({ address: ADDRESS, failed_at: 'x', reason }, ADDRESS).line; return l.length <= 150 && !/[\d_]/.test(l) && (l.match(/\./g) || []).length <= 2; }));
}

restoreClock();
const failed = results.filter((p) => !p).length;
console.log(`\n════ MAP LOOKUP, ITEM 749: ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
