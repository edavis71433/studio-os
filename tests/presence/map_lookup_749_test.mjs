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
  const hosts = async (country, address = '123 Main St, Townsville') => { const seen = []; await M.findAddress(address, async (u) => { seen.push(String(u)); return String(u).startsWith(CENSUS) ? answer() : json([{ lat: '43.65', lon: '-79.38' }]); }, country); return seen; };
  const US = '123 Main St, Townsville, CA 91502', ca = await hosts('CA'), others = [await hosts('', US), await hosts('U.S.A.', US), await hosts('United States', US), await hosts('PR', '123 Calle Uno, San Juan, PR 00901')];
  ok('outside the US, OpenStreetMap’s lookup is asked, for that country', ca.length === 1 && ca[0].startsWith(OSM) && /[?&]countrycodes=ca&/.test(ca[0]), ca.join(' '));
  ok('…and never for a US address, however the country is written, one with none named, or one in Puerto Rico', others.every((s) => s.length === 1 && s[0].startsWith(CENSUS)), JSON.stringify(others));
}

// ═══ B · each answer, kept as what it was ═══
{
  const why = async (reply, ...rest) => (await find(reply, ...rest)).error;
  ok('no match is “not found”', (await why(() => answer())) === 'not_found');
  ok('a refusal is kept with its number', (await why(() => new Response('Forbidden', { status: 403 }))) === 'lookup_403' && (await why(() => new Response('', { status: 429 }))) === 'lookup_429' && (await why(() => new Response('', { status: 500 }))) === 'lookup_500');
  ok('an address it can’t read (it answers 400 to a very long one) is “not found”: asking again wouldn’t help', (await why(() => json({ errors: ['too long'] }, 400))) === 'not_found' && (await why(() => new Response('', { status: 400 }), '1 High St', 'GB')) === 'lookup_400');
  ok('an answer it can’t make sense of is a failed lookup, never “not found”', (await why(() => new Response('<html>', { status: 200 }))) === 'lookup_failed' && (await why(() => json({ result: null }))) === 'lookup_failed' && (await why(() => answer({ ...EAST, coordinates: {} }))) === 'lookup_failed' && (await why(() => answer({ matchedAddress: 'x' }))) === 'lookup_failed');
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
  // The lookup gives the nearest thing it knows, and doesn't say so. Every row is what it really answered on Dec 21 and 22,
  // asked about public buildings and made-up numbers: the address, its answer, and the street as it took it apart
  // (name | before | kind | N or S before | after).
  const real = (matchedAddress, parts, x = -118.2455, y = 34.0516) => {
    const [, city, state, zip] = matchedAddress.split(', '), [streetName, preType = '', suffixType = '', preDirection = '', suffixDirection = ''] = parts.split('|');
    return { coordinates: { x, y }, addressComponents: { zip, city, state, streetName, preType, suffixType, preDirection, suffixDirection, preQualifier: '', suffixQualifier: '', fromAddress: '1', toAddress: '9999' }, matchedAddress };
  };
  const RIGHT = [
    ['400 S State St, Chicago, IL 60605', '400 S STATE ST, CHICAGO, IL, 60605', 'STATE||ST|S'],
    ['476 5th Ave, New York, NY 10018', '476 5TH AVE, NEW YORK, NY, 10018', '5TH||AVE'],
    ['1000 4th Ave, Seattle, WA 98104', '1000 4TH AVE, SEATTLE, WA, 98104', '4TH||AVE'],
    ['710 W Cesar Chavez St, Austin, TX 78701', '710 W CESAR CHAVEZ ST, AUSTIN, TX, 78701', 'CESAR CHAVEZ||ST|W'],
    ['100 N Garfield Ave, Pasadena, CA 91101', '100 N GARFIELD AVE, PASADENA, CA, 91101', 'GARFIELD||AVE|N'],
    ['100-110 N Garfield Ave, Pasadena, CA 91101', '110 N GARFIELD AVE, PASADENA, CA, 91101', 'GARFIELD||AVE|N'],
    ['41-17 Main St, Flushing, NY 11355', '41-17 MAIN ST, FLUSHING, NY, 11355', 'MAIN||ST'],
    ['613 E Broadway, Glendale, CA 91206', '613 E BROADWAY, GLENDALE, CA, 91206', 'BROADWAY|||E'],
    ['613 E Broadway St, Glendale, CA 91206', '613 E BROADWAY, GLENDALE, CA, 91206', 'BROADWAY|||E'],
    ['1685 Main St, Santa Monica, CA 90401', '1685 MAIN ST, SANTA MONICA, CA, 90401', 'MAIN||ST'],
    ['377 W Line St, Bishop, CA 93514', '377 W LINE ST, BISHOP, CA, 93514', 'LINE||ST|W'],
    ['200 South Spring Street, Los Angeles, CA 90012', '200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'],
    ['200 S Spring St Suite 5, Los Angeles, CA 90012', '200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'],
    ['City Hall, 200 S. Spring St., Suite 5, Los Angeles, CA 90012', '200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'],
    ['200 S Spring, Los Angeles, CA', '200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'],
    ['200 Spring St, Los Angeles, CA 90012', '200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'],
    ['630 W 5th St, Los Angeles, CA 90071', '630 W 5TH ST, LOS ANGELES, CA, 90012', '5TH||ST|W'],   // a ZIP code of the building's own
    ['901 G Street Northwest, Washington, DC 20001', '901 G ST NW, WASHINGTON, DC, 20001', 'G||ST||NW'],
    ['1600 Pennsylvania Avenue Northwest, Washington, DC 20500', '1600 PENNSYLVANIA AVE NW, WASHINGTON, DC, 20500', 'PENNSYLVANIA||AVE||NW'],
    ['191 N First St, San Jose, CA 95113', '191 N 1ST ST, SAN JOSE, CA, 95113', '1ST||ST|N'],
    ['15 Kellogg Blvd W, Saint Paul, MN 55102', '15 W KELLOGG BLVD, SAINT PAUL, MN, 55102', 'KELLOGG||BLVD|W'],
    ['2134 MLK Jr Way, Berkeley, CA 94704', '2134 MARTIN LUTHER KING JR WAY, BERKELEY, CA, 94704', 'MARTIN LUTHER KING JR||WAY'],
    ['2134 Dr. Martin Luther King Way, Berkeley, CA 94704', '2134 MARTIN LUTHER KING JR WAY, BERKELEY, CA, 94704', 'MARTIN LUTHER KING JR||WAY'],
    ['One Market St, San Francisco, CA 94105', '1 MARKET ST, SAN FRANCISCO, CA, 94105', 'MARKET||ST'],
    ['1 The Embarcadero, San Francisco, CA 94107', '1 THE EMBARCADERO, SAN FRANCISCO, CA, 94107', 'THE EMBARCADERO'],
    ['123 O’Farrell St, San Francisco, CA 94102', '123 OFARRELL ST, SAN FRANCISCO, CA, 94102', 'OFARRELL||ST'],
    ['4549 Chevy Chase Dr, La Cañada Flintridge, CA', '4549 CHEVY CHASE DR, LA CANADA FLINTRIDGE, CA, 91011', 'CHEVY CHASE||DR'],
    ['5 West End Ave, New York, NY 10023', '5 W END AVE, NEW YORK, NY, 10023', 'END||AVE|W'],   // streets named for a direction
    ['100 W North Ave, Chicago, IL 60610', '100 W NORTH AVE, CHICAGO, IL, 60610', 'NORTH||AVE|W'],
    ['100 North Ave, Chicago, IL 60610', '100 W NORTH AVE, CHICAGO, IL, 60610', 'NORTH||AVE|W'],
    ['1230 Avenue of the Americas, New York, NY 10020', '1230 AVE OF THE AMERICAS, NEW YORK, NY, 10020', 'OF THE AMERICAS|AVE'],
    ['200 N Avenue 50, Los Angeles, CA 90042', '200 N AVE 50, LOS ANGELES, CA, 90042', '50|AVE||N'],
    ['4165 N Highway 101, Tillamook, OR 97141', '4165 US HWY 101 N, TILLAMOOK, OR, 97141', '101|US HWY|||N'],
    ['4165 US-101, Tillamook, OR 97141', '4165 HWY 101 N, TILLAMOOK, OR, 97141', '101|HWY|||N'],
    ['23200 Pacific Coast Highway, Malibu, CA 90265', '23200 PACIFIC COAST HWY, MALIBU, CA, 90265', 'PACIFIC COAST||HWY'],
    ['100 State Route 35, Eatontown, NJ 07724', '100 STATE RTE 35, EATONTOWN, NJ, 07724', '35|STATE RTE'],
    ['500 FM 1960 Rd W, Houston, TX 77090', '500 FM 1960 RD W, HOUSTON, TX, 77090', 'FM 1960||RD||W'],
    ['242 Avenida Del Mar, San Clemente, CA 92672', '242 AVE DEL MAR, SAN CLEMENTE, CA, 92672', 'DEL MAR|AVE'],
    ['31495 El Camino Real, San Juan Capistrano, CA 92675', '31495 EL CAMINO REAL, SAN JUAN CAPISTRANO, CA, 92675', 'EL CAMINO REAL'],
    ['151 Calle de San Francisco, San Juan, PR 00901', '151 CLL SAN FRANCISCO, SAN JUAN, PR, 00901', 'SAN FRANCISCO|CLL'],
    ['1120 SW 5th Ave, Portland, Oregon', '1120 SW 5TH AVE, PORTLAND, OR, 97204', '5TH||AVE|SW'],
    ['200 S Spring St, Los Angeles CA', '200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'],
  ];
  const got = async (asked, ...ms) => find(() => answer(...ms), asked), no = [];
  for (const [asked, said, parts] of RIGHT) if ((await got(asked, real(said, parts))).lat !== 34.0516) no.push(`${asked} ← ${said}`);
  ok(`the right place, however the lookup writes it, has its pin (${RIGHT.length} it really answered)`, !no.length, no.join(' | '));

  // …and what isn't the address asked for: the first three really answered so, the rest are the nine the review found
  const SPRING = ['200 S SPRING ST, LOS ANGELES, CA, 90012', 'SPRING||ST|S'], OLIVE = ['275 E OLIVE AVE, BURBANK, CA, 91502', 'OLIVE||AVE|E'];
  const WRONG = [
    ['200 N Spring St, Los Angeles, CA 90012', ...SPRING, 'N for S, 300 metres off'],
    ['100 Garfield Pl, Pasadena, CA 91101', '100 N GARFIELD AVE, PASADENA, CA, 91101', 'GARFIELD||AVE|N', 'Place for Avenue'],
    ['1 Broadway Plaza, Walnut Creek, CA 94596', '1 BROADWAY LN, WALNUT CREEK, CA, 94596', 'BROADWAY||LN', 'Plaza for Lane'],
    ['275 E Olive Ave, Burbank, CA 91502', '275 E ORANGE GROVE AVE, BURBANK, CA, 91502', 'ORANGE GROVE||AVE|E', 'another street'],
    ['275 E Olive Ave, Burbank, CA 91502', '275 E OLIVIA ST, BURBANK, CA, 91502', 'OLIVIA||ST|E', 'a street spelt like it'],
    ['275 E Olive Grove Ave, Burbank, CA 91502', ...OLIVE, 'a longer name'],
    ['275 E Olive Ave Suite 200, Burbank, CA 91502', '200 E OLIVE AVE, BURBANK, CA, 91502', 'OLIVE||AVE|E', 'the suite for the house number'],
    ['PO Box 100, Burbank, CA 91503', '100 E OLIVE AVE, BURBANK, CA, 91502', 'OLIVE||AVE|E', 'a PO box'],
    ['4500 Highway 101 N, Seaside, OR 97138', '101 N HOLLADAY DR, SEASIDE, OR, 97138', 'HOLLADAY||DR|N', 'a road’s number for the house number'],
    ['277 E Olive Ave, Burbank, CA 91502', ...OLIVE, 'another house number'],
    ['300 S 7th St, Springfield, IL', '300 S 7TH ST, RIVERTON, IL, 62561', '7TH||ST|S', 'another town, no ZIP code typed'],
    ['1120 SW 5th Ave, Portland, Oregon 97204', '1120 5TH AVE, PORTLAND, ME, 04101', '5TH||AVE', 'another state'],
    ['100 Queen St W, Toronto, ON M5H 2N2', '100 QUEEN ST, TORONTO, OH, 43964', 'QUEEN||ST', 'another country'],
    ['200 S Spring St, Los Angeles, NV 89101', ...SPRING, 'another state and ZIP code'],
    ['200 S Spring St, Glendale, CA 91204', ...SPRING, 'another town and ZIP code'],
    ['200 S Spring St, Los Angeles, CA 91402', ...SPRING, 'the same town, a ZIP code from another part of it'],
    ['901 G St SE, Washington, DC 20003', '901 G ST NW, WASHINGTON, DC, 20001', 'G||ST||NW', 'SE for NW'],
  ];
  const wrong = [];
  for (const [asked, said, parts, what] of WRONG) if ((await got(asked, real(said, parts))).error !== 'not_found') wrong.push(`${what}: ${asked} ← ${said}`);
  ok(`the wrong place never has a pin, however near it is spelt (${WRONG.length} ways)`, !wrong.length, wrong.join(' | '));
  ok('the right one among wrong ones is found', (await got('275 E Olive Ave, Burbank, CA 91502', real('275 E ORANGE GROVE AVE, BURBANK, CA, 91502', 'ORANGE GROVE||AVE|E', -118.1, 34.9), real(...OLIVE))).lat === 34.0516);
  ok('a road whose whole name comes as one, US HWY 101, is still that road', M.sameAddress(real('4500 US HWY 101 N, SEASIDE, OR, 97138', 'US HWY 101||||N'), '4500 Highway 101 N, Seaside, OR 97138') && !M.sameAddress(real('4500 US HWY 26, SEASIDE, OR, 97138', 'US HWY 26'), '4500 Highway 101 N, Seaside, OR 97138'));

  ok('a town that ends like a state is still that town: Rocky Mount isn’t in Montana', M.sameAddress(real('331 S FRANKLIN ST, ROCKY MOUNT, NC, 27804', 'FRANKLIN||ST|S'), '331 S Franklin St, Rocky Mount, NC') && !M.sameAddress(real('331 S FRANKLIN ST, ROCKY MOUNT, NC, 27804', 'FRANKLIN||ST|S'), '331 S Franklin St, Rocky Mount'));

  // no ZIP code and no state: no answer could be trusted, so nothing is asked
  let asks = 0;
  const bare = async (address) => (await M.findAddress(address, async () => { asks++; return answer(real(...OLIVE)); }, 'US')).error;
  ok('an address with no ZIP code and no state fits several places (there is a Main St in every state): it isn’t asked for', (await Promise.all(['275 E Olive Ave', '275 E Olive Ave, Burbank', '275 E Olive Ave, Rocky Mount'].map(bare))).every((x) => x === 'several') && asks === 0, String(asks));
  ok('…and a postcode that isn’t a US one is an address it doesn’t know', (await bare('100 Queen St W, Toronto, Ontario M5H 2N2')) === 'not_found' && asks === 0, String(asks));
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

// ═══ G2 · one map in Files, however the address was typed ═══
{
  // Street, then town and state, then ZIP code, saved one after the other with the page opened in between, left a map in Files
  // each time, all of them counted in the site's space.
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.includes('/upload/sign/')) return (init.method || 'GET').toUpperCase() === 'POST' ? json({ url: '/object/upload/sign/x?token=t' }) : new Response('{}', { status: 200 });
    return inner(url, init);
  };
  const at = (n, x) => ({ ...place(x, 34.1817), matchedAddress: `${n} E OLIVE AVE, BURBANK, CA, 91502` });
  let asked = '';
  const w = world({ lookup: () => answer(/^123/.test(asked) ? at(123, -118.3078) : at(240, -118.3051)) });
  const fetcher = async (url, init) => { const u = new URL(String(url)); if (u.href.startsWith(CENSUS)) asked = u.searchParams.get('address'); return w.fetcher(url, init); };
  let clock = NOW;
  const type = async (more) => { db.tables.presence_locations[0] = { ...LOC, ...more }; clock += 2 * 24 * 60 * MIN; return K.ensurePlaceMap(SITE, clock, fetcher); };
  const pics = () => (db.tables.presence_media || []).filter((m) => m.collection === 'map'), inFiles = () => pics().filter((m) => !m.deleted_at);
  reset(null);
  const steps = [await type({ city: '', region: '', postal_code: '' }), await type({ region: '', postal_code: '' }), await type({ postal_code: '' }), await type({})];
  const [one] = inFiles();
  ok('an address typed a piece at a time leaves one map in Files, not one for each piece', steps.join() === 'failed,failed,drawn,kept' && pics().length === 1 && noteNow().media_id === one.id && noteNow().address === ADDRESS && w.asked.lookups === 2, JSON.stringify([steps, pics().length, noteNow(), w.asked]));
  ok('…described as the address is written now', one.alt_text === `Map of ${ADDRESS}` && one.metadata.address === ADDRESS, JSON.stringify([one.alt_text, one.metadata]));
  const moved = await type({ address_line1: '240 E Olive Ave' }), old = pics().find((m) => m.id === one.id);
  ok('a new place draws its own, and the last one goes to the Trash, which says who put it there', moved === 'drawn' && inFiles().length === 1 && noteNow().media_id === inFiles()[0].id && !!old.trashed_at && old.metadata.trashed_by === 'Studio OS, when the address changed' && !noteNow().last, JSON.stringify([moved, pics().map((m) => [m.id, m.trashed_at, m.metadata]), noteNow()]));
  ok('…and moving back has its map again: that wasn’t the owner’s delete', (await type({})) === 'drawn' && inFiles().length === 1 && inFiles()[0].alt_text === `Map of ${ADDRESS}`);
  // one that something else shows stays, and one the owner described keeps their words
  const [shown] = inFiles();
  db.tables.presence_settings[0].blocks = [{ type: 'image', image_id: shown.id }];
  await type({ address_line1: '240 E Olive Ave' });
  ok('a map the owner has also put in a section stays in Files', inFiles().length === 2 && !pics().find((m) => m.id === shown.id).trashed_at);
  reset(null); await type({ postal_code: '' }); inFiles()[0].alt_text = 'Our shop, on the corner of First and Olive'; await type({});
  ok('a map the owner described keeps their words', inFiles().length === 1 && inFiles()[0].alt_text === 'Our shop, on the corner of First and Olive' && noteNow().address === ADDRESS, JSON.stringify(inFiles()));
  // the map there was is kept in mind while the next address can't be found, so it is still tidied away
  reset(null); await type({}); const lost = await type({ postal_code: '', region: '' }); await type({ address_line1: '240 E Olive Ave' });
  ok('…also when an address in between had none', lost === 'failed' && inFiles().length === 1 && pics().length === 2, JSON.stringify([lost, pics().length, inFiles().length]));
  // the owner's own delete is still theirs: that address isn't drawn again
  reset(null); await type({}); { const m = inFiles()[0]; m.deleted_at = m.trashed_at = '2026-12-22T00:00:00Z'; m.metadata = { ...m.metadata, trashed_by: 'Maria' }; } await type({ address_line1: '240 E Olive Ave' });
  ok('a map its owner deleted isn’t drawn again, after a move and back either', (await type({})) === 'kept' && inFiles().filter((m) => m.metadata.address === ADDRESS).length === 0, JSON.stringify(noteNow()));
  // no room left in Files: said, rather than "it tries again by itself"
  reset(null);
  const withUploads = globalThis.fetch;
  globalThis.fetch = async (url, init) => (/\/rpc\/\w*media_usage/.test(String(url)) ? json([{ files: 100_000, bytes: 1 }]) : withUploads(url, init));
  const full = await type({}), why = K.placeMapWhy(noteNow(), ADDRESS);
  ok('with no room left in Files, no map is kept and the line says what to do', full === 'failed' && !pics().length && why.state === 'full' && /no room left in Files.*Remove a few files/.test(why.line), JSON.stringify([full, noteNow(), why]));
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
  const PIC = { id: '7a7a7a7a-1111-4222-8333-444455556666', site_id: SITE, alt_text: `Map of ${ADDRESS}`, collection: 'map', storage_path: 'x/map.png', mime: 'image/png', metadata: { address: ADDRESS }, deleted_at: '2026-12-20T20:00:00Z', trashed_at: '2026-12-20T20:00:00Z', created_at: '2026-12-01T20:00:00Z' };
  reset({ address: ADDRESS, media_id: PIC.id }, LOC, [{ ...PIC }]);
  const binned = said(await page());
  ok('its picture deleted in Files: the line says so, and where to put it back', binned?.state === 'deleted' && binned.line === 'The map of your address was deleted in Files, so no map shows. Put it back from the Trash there to show it.', JSON.stringify(binned));
  const gone = await of({ failed_at: undefined, media_id: PIC.id });
  ok('…and once it has left the Trash for good, the line no longer says to put it back', gone?.state === 'deleted' && gone.line === 'The map of your address was deleted for good, so no map shows. You can add your own picture to a Map section.', JSON.stringify(gone));
  const noZip = K.placeMapWhy({ address: '100 Main St, Springfield, IL', failed_at: 'x', reason: 'several' }, '100 Main St, Springfield, IL').line;
  ok('with no ZIP code typed, one that fits two places asks for that', noZip === 'Your address fits more than one place, so no map shows. Add its ZIP code in Business details.', noZip);
  ok('no address, or a business that goes to its customers: nothing to say', (await of(null, null)) === null && (await of({ reason: 'not_found' }, { ...LOC, goes_to_customers: true })) === null);
  // with its map drawn, and on a published page, there is nothing of it
  const MAP = '7a7a7a7a-1111-4222-8333-444455556666';
  reset({ address: ADDRESS, media_id: MAP }, LOC, [{ id: MAP, site_id: SITE, alt: 'Map', collection: 'map', storage_path: 'x/map.png', mime: 'image/png', width: 768, height: 432, variants: {}, content_hash: 'abc', deleted_at: null, created_at: '2026-12-21T20:00:00Z' }]);
  const drawn = await page();
  ok('with its map drawn the draft shows it, and says nothing', /class="[^"]*block-map/.test(drawn) && drawn.includes('OpenStreetMap</a> contributors') && said(drawn) === null, drawn.slice(0, 300));
  ok('every line is short and plain: one or two sentences, no number or code in it', ['not_found', 'several', 'lookup_403', 'tiles_403', 'files', 'full'].every((reason) => { const l = K.placeMapWhy({ address: ADDRESS, failed_at: 'x', reason }, ADDRESS).line; return l.length <= 150 && !/[\d_]/.test(l) && (l.match(/\./g) || []).length <= 2; }));
}

// ═══ I · a save made while the map was being drawn ═══
{
  // In the editor's own order, through the real routes: the version it holds (GET /changes), the page (GET /preview), the map
  // drawn behind it, then the first save. The map moved the draft's version, so that save was refused as somebody else's change.
  const { handleSettings } = await import(`${P}/routes/content.ts`), { handleChanges } = await import(`${P}/routes/room.ts`);
  const { withDraftVersion, noteDraftBefore } = await import(`${P}/lib/optimistic_lock.ts`), { svc } = await import(`${P}/lib/db.ts`);
  const who = { kind: 'client', userId: 'u1', tenantId: null, role: 'client', email: 'owner@bakery.example', jwt: 'jwt', requestId: 'r1', scope: { site_id: SITE } };
  const inner = globalThis.fetch, waits = [], w = world();
  globalThis.EdgeRuntime = { waitUntil: (p) => waits.push(p) };   // the live server's: what is drawn after the answer
  const names = Deno.resolveDns; Object.defineProperty(Deno, 'resolveDns', { configurable: true, value: async (_h, t) => (t === 'A' ? ['203.0.113.9'] : []) });
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.includes('/upload/sign/')) return (init.method || 'GET').toUpperCase() === 'POST' ? json({ url: '/object/upload/sign/x?token=t' }) : new Response('{}', { status: 200 });
    return [CENSUS, TILES].some((x) => u.href.startsWith(x)) ? w.fetcher(url, init) : inner(url, init);
  };
  reset(null);
  const version = async () => (await (await handleChanges({ ...site }, {}, { principal: who, who: true })).json()).data.draft_hash;
  const open = async () => { const r = await handlePreview(new Request('https://fn.test/functions/v1/presence/preview?version=draft&page=%2F'), { ...site }, {}); const html = await r.text(); await Promise.all(waits.splice(0)); return html; };
  const save = async (text, held) => {
    const req = new Request('https://fn.test/functions/v1/presence/settings', { method: 'PUT', headers: { 'If-Match': held, 'Content-Type': 'application/json' }, body: JSON.stringify({ blocks: [{ type: 'map' }, { type: 'richtext', title: 'About', body: text }] }) });
    await noteDraftBefore(req, '/settings', { ...site });
    const r = await withDraftVersion(req, await handleSettings(req, svc, { ...site }, who, {}));
    return { status: r.status, version: r.headers.get('X-Draft-Version'), error: (await r.json()).error };
  };
  const held = await version(), before = await open();
  ok('the map is drawn behind the page that was opened', !!noteNow()?.media_id && !before.includes('OpenStreetMap</a> contributors'), JSON.stringify(noteNow()));
  ok('…the draft is the version it was: a map the server drew is nobody’s change', (await version()) === held);
  ok('…and the next preview shows it, not the page kept from before', (await open()).includes('OpenStreetMap</a> contributors'));
  const first = await save('Baked each morning.', held), second = await save('Baked twice a day.', first.version || held);
  ok('so the first save of the visit is taken, and the next one too', first.status === 200 && second.status === 200, JSON.stringify([first, second]));
  ok('a save that really is out of date is still refused', (await save('An older page', held)).status === 409);
  globalThis.fetch = inner; Object.defineProperty(Deno, 'resolveDns', { configurable: true, value: names }); delete globalThis.EdgeRuntime;
}

// ═══ J · the list of changes names it ═══
{
  // The map goes up with the next publish and nobody saved it, so it was in no list. Said only when a page shows it, which is
  // held here against the drawn pages themselves.
  const { fixture } = await import('./full_fixture.mjs'), { renderSnapshot } = await import(`${P}/lib/render.ts`), { describeChanges } = await import(`${P}/lib/diff.ts`), { placeMapAddress } = await import(`${P}/lib/place_map_core.ts`), { liveContent } = await import(`${P}/lib/page_access.ts`);
  const GETS = 'Your site gets a map of your address.', AGAIN = 'The map of your address is drawn again.', OFF = 'The map of your address comes off your site.';
  const pic = (name) => ({ alt: name, variants: { w400: `/img/${name}-400.webp`, w800: `/img/${name}-800.webp` }, width: 768, height: 432 });
  const said = (draft, live) => describeChanges(draft.content, live.content, { template: draft.template_slug }).changes.map((c) => c.sentence).filter((x) => /map of your address/.test(x));
  const drawnOn = async (snap) => Object.values(await renderSnapshot({ ...snap, content: liveContent(snap.content, new Set()).content }, { baseUrl: 'https://bakery.example' })).some((f) => typeof f === 'string' && /\/img\/themap/.test(f));
  const of = (slug, settings, map = 'themap') => { const s = fixture(slug); s.content.settings = { ...s.content.settings, ...settings, ...(map ? { place_map: { address: placeMapAddress(s.content.locations[0]), image: pic(map) } } : {}) }; return s; };
  const contact = (blocks) => ({ slug: 'more-contact', title: 'Contact', serves: 'contact', blocks }), OWN = { type: 'map', title: 'Find us', image: pic('own') }, BARE = { type: 'map', title: 'Find us', image: null };
  const CASES = [
    ['Contact, on every site with an address', {}, true],
    ['Contact has a map of the owner’s own', { pages: [contact([OWN])] }, false],
    ['…and a Map section elsewhere has no picture', { pages: [contact([OWN]), { slug: 'visit', title: 'Visit', blocks: [BARE] }] }, true],
    ['…or it is for another address', { pages: [contact([OWN]), { slug: 'visit', title: 'Visit', blocks: [{ ...BARE, address: '9 Elm St, Townsville' }] }] }, false],
    ['Contact’s own Map section has no picture', { pages: [contact([BARE])] }, true],
    ['the only place for it is a page kept private', { pages: [contact([OWN]), { slug: 'staff', title: 'Staff', access: 'private', blocks: [BARE] }] }, false],
  ];
  const no = [];
  for (const slug of ['harbor', 'business-classic', 'restaurant-classic']) for (const [what, settings, shows] of CASES) {
    const live = of(slug, settings, ''), draft = of(slug, settings), up = said(draft, live).join(), off = said(live, draft).join();
    if (up !== (shows ? GETS : '') || off !== (shows ? OFF : '') || (await drawnOn(draft)) !== shows) no.push(`${slug}, ${what}: ${up || 'nothing'} / ${off || 'nothing'}`);
  }
  ok('a map the next publish puts up, or takes off, is in the list, and only when a page shows it', !no.length, no.join(' | '));
  ok('…drawn for a new address, it says so; the same map says nothing', said(of('harbor', {}, 'themap2'), of('harbor', {})).join() === AGAIN && !said(of('harbor', {}), of('harbor', {})).length);
}

restoreClock();
const failed = results.filter((p) => !p).length;
console.log(`\n════ MAP LOOKUP, ITEM 749: ${results.length - failed}/${results.length} ${failed ? 'FAILED' : 'PASSED'} ════`);
if (failed) Deno.exit(1);
