// ── Builder item 749: a map of the business's own address, drawn here (review Dec 13, 11 #9, 12 K10) ──
// The Contact page had only a "Get directions" link, and a Map section showed a map only when the
// owner found and uploaded a picture of one; Wix put a map on the typed address without being
// asked. Published sites load nothing from another company (no map embed, no tiles, no key): so
// the server draws the map once, as a picture, and keeps it in Files like any photo. The address
// is found by the US Census Bureau's free lookup (no key, no account), or OpenStreetMap's (Nominatim)
// outside the US; the map is made from OpenStreetMap's own tiles around it, with a pin on the spot, and
// the page credits OpenStreetMap under it, as its licence asks.
//
// The pure part: where a place falls on the map's tiles, reading a tile (PNG), putting the tiles
// together, the pin. The I/O part, drawPlaceMap: one address lookup and a few tiles, with time
// limits, once per address (routes/preview.ts asks, after it answers; lib/place_map.ts keeps it).
import { guardedFetch } from '../../_shared/tools/url_guard.ts';
import { mapKey, MAP_CREDIT_HTML } from './place_map_core.ts';
export { mapKey, MAP_CREDIT_HTML };   // the small pure parts live in place_map_core.ts (loaded at every start)

export const MAP_W = 768, MAP_H = 432, MAP_ZOOM = 16;   // 16:9, at most 4 by 3 tiles
const TILE = 256;
const WHO = 'StudioOS-Map/1.0', UA = `${WHO} (+https://davisdigitalstudio.com)`;   // the app's own name; OpenStreetMap's policy asks for an address too
const LIMIT_MS = 8000;   // each ask, the lookup's and each tile's
/** Every ask goes out through the address guard: an inside address, one it is sent on to included, is refused.
 *  The limit (the ask's own signal) covers the guard's name check too, which has none of its own. */
const guarded = ((input: string | URL | Request, init?: RequestInit) => Promise.race([
  guardedFetch(String(input), init),
  new Promise<never>((_, stop) => init?.signal?.addEventListener('abort', () => stop(init.signal!.reason), { once: true })),
])) as typeof fetch;

/** A place's position in pixels on the whole map at zoom `z` (Web Mercator, 256-pixel tiles). Pure. */
export function lonLatToPixel(lon: number, lat: number, z: number): { x: number; y: number } {
  const n = 2 ** z * TILE;
  const la = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
  return { x: ((lon + 180) / 360) * n, y: ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n };
}

/** The tiles a picture `w` by `h` centred on the place needs, where the picture's corner falls on
 *  them, and where the pin goes in the picture. Pure. */
export function mapFrame(lon: number, lat: number, z = MAP_ZOOM, w = MAP_W, h = MAP_H): { left: number; top: number; pin: { x: number; y: number }; tiles: Array<{ x: number; y: number; at: { x: number; y: number } }> } {
  const c = lonLatToPixel(lon, lat, z);
  const left = Math.round(c.x - w / 2), top = Math.round(c.y - h / 2);
  const span = 2 ** z;
  const tiles: Array<{ x: number; y: number; at: { x: number; y: number } }> = [];
  for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + h - 1) / TILE); ty++) {
    if (ty < 0 || ty >= span) continue;
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + w - 1) / TILE); tx++) {
      tiles.push({ x: ((tx % span) + span) % span, y: ty, at: { x: tx * TILE - left, y: ty * TILE - top } });
    }
  }
  return { left, top, pin: { x: c.x - left, y: c.y - top }, tiles };
}

/** The deflated bytes, stopping (null) past `max`: a tile can't unpack into more than its picture
 *  holds (PR 703 review S7). */
async function inflate(data: Uint8Array, max: number): Promise<Uint8Array | null> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** A PNG's pixels as RGBA, for the kinds map tiles come in: 8 bits a channel, grey, colour,
 *  a palette (with its see-through table), grey or colour with see-through, not interlaced; a
 *  palette or grey also at 1, 2 or 4 bits (builder item 749). Null for anything else or a broken file. */
export async function decodePng(bytes: Uint8Array): Promise<{ width: number; height: number; rgba: Uint8Array } | null> {
  try {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    if (bytes.length < 33 || sig.some((v, i) => bytes[i] !== v)) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let width = 0, height = 0, depth = 0, type = -1, interlace = 0;
    let palette: Uint8Array | null = null, alpha: Uint8Array | null = null;
    const parts: Uint8Array[] = [];
    for (let i = 8; i + 8 <= bytes.length;) {
      const len = dv.getUint32(i), kind = String.fromCharCode(...bytes.subarray(i + 4, i + 8));
      const body = bytes.subarray(i + 8, i + 8 + len);
      if (kind === 'IHDR') { width = dv.getUint32(i + 8); height = dv.getUint32(i + 12); depth = bytes[i + 16]; type = bytes[i + 17]; interlace = bytes[i + 20]; }
      else if (kind === 'PLTE') palette = body;
      else if (kind === 'tRNS') alpha = body;
      else if (kind === 'IDAT') parts.push(body);
      else if (kind === 'IEND') break;
      i += 12 + len;
    }
    const ch = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[type];
    // builder item 749 (live checks, Dec 21): a palette of 16 colours or fewer may be written at 4, 2 or 1 bits a pixel,
    // as a quiet map tile can be; one such tile was refused, and with it the whole map ("tiles"). A palette or a grey
    // picture reads at 1, 2, 4 or 8 bits; the others at 8.
    const small = depth === 1 || depth === 2 || depth === 4;
    if (!width || !height || width > 4096 || height > 4096 || !(depth === 8 || (small && (type === 3 || type === 0))) || interlace !== 0 || !ch || (type === 3 && !palette)) return null;
    const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0; for (const p of parts) { joined.set(p, at); at += p.length; }
    const bpp = small ? 1 : ch;   // the bytes a filter steps back by: a whole pixel, or one byte below 8 bits
    const stride = Math.ceil(width * ch * depth / 8);
    const raw = await inflate(joined, (stride + 1) * height);
    if (!raw || raw.length < (stride + 1) * height) return null;
    const packed = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? packed[row + x - bpp] : 0, b = y ? packed[up + x] : 0, c = y && x >= bpp ? packed[up + x - bpp] : 0;
        let v = raw[src + x];
        if (f === 1) v += a;
        else if (f === 2) v += b;
        else if (f === 3) v += (a + b) >> 1;
        else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        else if (f !== 0) return null;
        packed[row + x] = v & 255;
      }
    }
    // one sample a byte: below 8 bits each byte holds 8 / depth pixels, the first in its highest bits; a grey
    // sample is stretched to 0 to 255 (a palette entry is an index, kept as it is)
    let px = packed;
    if (small) {
      px = new Uint8Array(width * height);
      const per = 8 / depth, mask = (1 << depth) - 1, scale = type === 0 ? 255 / mask : 1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const v = (packed[y * stride + Math.floor(x / per)] >> (8 - depth * (1 + (x % per)))) & mask;
        px[y * width + x] = Math.round(v * scale);
      }
    }
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const o = i * 4;
      if (type === 3) { const k = px[i]; rgba[o] = palette![k * 3] ?? 0; rgba[o + 1] = palette![k * 3 + 1] ?? 0; rgba[o + 2] = palette![k * 3 + 2] ?? 0; rgba[o + 3] = alpha && k < alpha.length ? alpha[k] : 255; }
      else if (type === 0) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[i]; rgba[o + 3] = 255; }
      else if (type === 4) { rgba[o] = rgba[o + 1] = rgba[o + 2] = px[i * 2]; rgba[o + 3] = px[i * 2 + 1]; }
      else if (type === 2) { rgba[o] = px[i * 3]; rgba[o + 1] = px[i * 3 + 1]; rgba[o + 2] = px[i * 3 + 2]; rgba[o + 3] = 255; }
      else { rgba.set(px.subarray(i * 4, i * 4 + 4), o); }
    }
    return { width, height, rgba };
  } catch { return null; }
}

/** The picture from its tiles (each decoded, or null for a tile that didn't come: left a plain
 *  light grey), with the pin on the place. Pure. */
export function composeMap(frame: ReturnType<typeof mapFrame>, tiles: Array<{ width: number; height: number; rgba: Uint8Array } | null>, w = MAP_W, h = MAP_H): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { out[i * 4] = 236; out[i * 4 + 1] = 233; out[i * 4 + 2] = 226; out[i * 4 + 3] = 255; }
  frame.tiles.forEach((t, k) => {
    const img = tiles[k];
    if (!img) return;
    for (let y = 0; y < img.height; y++) {
      const oy = t.at.y + y; if (oy < 0 || oy >= h) continue;
      for (let x = 0; x < img.width; x++) {
        const ox = t.at.x + x; if (ox < 0 || ox >= w) continue;
        const s = (y * img.width + x) * 4, d = (oy * w + ox) * 4, a = img.rgba[s + 3] / 255;
        for (let c = 0; c < 3; c++) out[d + c] = Math.round(img.rgba[s + c] * a + out[d + c] * (1 - a));
      }
    }
  });
  drawPin(out, w, h, frame.pin.x, frame.pin.y);
  return out;
}

/** A map pin whose point is at (px, py): a red drop with a white dot and a soft shadow, its
 *  edges smoothed (each pixel sampled 4 by 4). Pure; draws into `rgba`. */
export function drawPin(rgba: Uint8Array, w: number, h: number, px: number, py: number): void {
  const R = 13, cy = py - 25;   // the head's centre, above the point
  const inHead = (x: number, y: number) => (x - px) ** 2 + (y - cy) ** 2 <= R * R;
  // the drop: the head and the two lines from its sides down to the point
  const inDrop = (x: number, y: number) => {
    if (inHead(x, y)) return true;
    if (y < cy || y > py) return false;
    const half = R * (py - y) / (py - cy);
    return Math.abs(x - px) <= half * 0.82;
  };
  const inDot = (x: number, y: number) => (x - px) ** 2 + (y - cy) ** 2 <= 5 * 5;
  const paint = (x: number, y: number, rgb: [number, number, number], cover: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h || cover <= 0) return;
    const o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) rgba[o + c] = Math.round(rgb[c] * cover + rgba[o + c] * (1 - cover));
  };
  const x0 = Math.floor(px - R - 4), x1 = Math.ceil(px + R + 4), y0 = Math.floor(cy - R - 4), y1 = Math.ceil(py + 4);
  const sample = (fn: (x: number, y: number) => boolean, x: number, y: number) => { let n = 0; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (fn(x + (i + 0.5) / 4, y + (j + 0.5) / 4)) n++; return n / 16; };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) paint(x, y, [0, 0, 0], sample((a, b) => inDrop(a - 1.5, b - 2), x, y) * 0.25);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) paint(x, y, [217, 48, 37], sample(inDrop, x, y));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) paint(x, y, [255, 255, 255], sample(inDot, x, y));
}

type Spot = { lat: number; lon: number };
/** Where the Census Bureau's lookup reaches: the US and its islands. */
const CENSUS_KNOWS = /^(?:US|PR|GU|VI|AS|MP)$/;
const spotOf = (lat: unknown, lon: unknown): Spot | null => {
  const at = { lat: Number(lat ?? NaN), lon: Number(lon ?? NaN) };
  return Number.isFinite(at.lat) && Number.isFinite(at.lon) && Math.abs(at.lat) <= 85 && Math.abs(at.lon) <= 180 ? at : null;
};

interface CensusMatch { matchedAddress?: unknown; coordinates?: { x?: unknown; y?: unknown }; addressComponents?: { zip?: unknown; city?: unknown; state?: unknown; preDirection?: unknown; suffixDirection?: unknown; preType?: unknown; suffixType?: unknown; streetName?: unknown; preQualifier?: unknown; suffixQualifier?: unknown } }

// ── Is what the lookup found the address that was asked for? ──
// It answers with the nearest thing it knows and doesn't say so (asked of public buildings, Dec 21 and 22): 200 S Spring St
// for 200 N Spring St, 300 metres off; 100 N Garfield Ave for 100 Garfield Pl; 1 Broadway Ln for 1 Broadway Plaza. It also
// writes a street its own way: First as 1ST, Calle as CLL, MLK in full, 15 Kellogg Blvd W as 15 W KELLOGG BLVD. So both are
// put in the same words and compared part by part. A pin on the wrong door is worse than none.
const pairs = (list: string): Record<string, string> => Object.fromEntries(list.split(',').map((x) => x.split(':')));
const SHORT = pairs('NORTH:N,SOUTH:S,EAST:E,WEST:W,NORTHEAST:NE,NORTHWEST:NW,SOUTHEAST:SE,SOUTHWEST:SW,'
  + 'STREET:ST,STR:ST,AVENUE:AVE,AV:AVE,AVENIDA:AVE,BOULEVARD:BLVD,DRIVE:DR,ROAD:RD,LANE:LN,COURT:CT,PLACE:PL,PARKWAY:PKWY,PKY:PKWY,CIRCLE:CIR,TERRACE:TER,TERR:TER,'
  + 'TRAIL:TRL,SQUARE:SQ,PLAZA:PLZ,ALLEY:ALY,EXPRESSWAY:EXPY,FREEWAY:FWY,TURNPIKE:TPKE,CROSSING:XING,CENTER:CTR,CENTRE:CTR,COVE:CV,GROVE:GRV,POINT:PT,RIDGE:RDG,CAUSEWAY:CSWY,CALLE:CLL,'
  + 'TRACE:TRCE,BEND:BND,LANDING:LNDG,HILL:HL,VIEW:VW,CRESCENT:CRES,HOLLOW:HOLW,MANOR:MNR,KNOLL:KNL,GLEN:GLN,BYPASS:BYP,EXTENSION:EXT,CAMINO:CAM,PASEO:PSO,'
  + 'HIGHWAY:HWY,ROUTE:HWY,RTE:HWY,RT:HWY,SR:STATE HWY,CR:CO RD,COUNTY:CO,SAINT:ST,MOUNT:MT,FORT:FT,'
  + 'ONE:1,FIRST:1ST,SECOND:2ND,THIRD:3RD,FOURTH:4TH,FIFTH:5TH,SIXTH:6TH,SEVENTH:7TH,EIGHTH:8TH,NINTH:9TH,TENTH:10TH,ELEVENTH:11TH,TWELFTH:12TH');
const KINDS = new Set(('ST AVE BLVD DR RD LN CT PL PKWY CIR TER TRL SQ PLZ ALY EXPY FWY TPKE XING CTR CV GRV PT RDG CSWY CLL HWY WAY LOOP PIKE ROW WALK PATH RUN PASS VIA '
  + 'TRCE BND LNDG HL VW CRES HOLW MNR KNL GLN BYP PARK MALL SPUR CAM PSO').split(' '));
const IN_FRONT = new Set('US STATE CO I THE DE DEL'.split(' '));   // words before a street's name that the lookup may leave out
const WAY = /^(?:[NS][EW]?|[EW])$/, UNIT = /^(?:SUITE|STE|UNIT|APT|APARTMENT|FL|FLOOR|RM|ROOM|BLDG|BUILDING|SPC|SPACE|LOT|NO|SHOP|STALL|BOOTH|LEVEL|LOWER|UPPER|REAR|PMB|\d+[A-Z]?|[A-Z])$/;
const STATES = pairs('ALABAMA:AL,ALASKA:AK,ARIZONA:AZ,ARKANSAS:AR,CALIFORNIA:CA,CALIF:CA,COLORADO:CO,CONNECTICUT:CT,DELAWARE:DE,FLORIDA:FL,GEORGIA:GA,HAWAII:HI,IDAHO:ID,ILLINOIS:IL,INDIANA:IN,IOWA:IA,KANSAS:KS,KENTUCKY:KY,'
  + 'LOUISIANA:LA,MAINE:ME,MARYLAND:MD,MASSACHUSETTS:MA,MICHIGAN:MI,MINNESOTA:MN,MISSISSIPPI:MS,MISSOURI:MO,MONTANA:MT,NEBRASKA:NE,NEVADA:NV,NEW HAMPSHIRE:NH,NEW JERSEY:NJ,NEW MEXICO:NM,NEW YORK:NY,N CAROLINA:NC,N DAKOTA:ND,'
  + 'OHIO:OH,OKLAHOMA:OK,OREGON:OR,PENNSYLVANIA:PA,RHODE ISLAND:RI,S CAROLINA:SC,S DAKOTA:SD,TENNESSEE:TN,TEXAS:TX,UTAH:UT,VERMONT:VT,VIRGINIA:VA,WASHINGTON:WA,W VIRGINIA:WV,WISCONSIN:WI,WYOMING:WY,'
  + 'DISTRICT OF COLUMBIA:DC,PUERTO RICO:PR,GUAM:GU,VIRGIN ISLANDS:VI,AMERICAN SAMOA:AS,NORTHERN MARIANA ISLANDS:MP');
const CODES = new Set(Object.values(STATES));

/** Words as the lookup writes them: capitals, no accents, dots or apostrophes, its own short forms. */
const wordsOf = (x: unknown) => String(x ?? '').normalize('NFD').replace(/[\u0300-\u036f.'’]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ')
  .replace(/\b(?:DR )?(?:MARTIN LUTHER KING|M ?L ?K|M ?L KING)(?: JR)?\b/g, 'MLK').split(' ').filter(Boolean).flatMap((w) => (SHORT[w] || w).split(' '));
const digits = (x: unknown) => String(x ?? '').replace(/\D/g, '');
/** The ZIP code an address ends with, or ''. Pure. */
export const zipOf = (address: string) => (/\b(\d{5})(?:-\d{4})?$/.exec(address) || [])[1] || '';

/** The two letters of the state a line ends with, as they were typed: Rocky Mount isn't in Montana. */
const codeAt = (line: string) => { const end = (line.split(/\s+/).pop() || '').replace(/\./g, '').toUpperCase(); return CODES.has(end) ? end : ''; };
/** The state a line ends with, or '' when there is none that can be read. */
function stateAt(line: string): string {
  const w = wordsOf(line);
  return codeAt(line) || [3, 2, 1].map((n) => STATES[w.slice(-n).join(' ')]).find(Boolean) || '';
}
/** What the address says of its town, its state and its ZIP code; a town may be any part after the street. */
function whereIn(address: string): { towns: string[]; state: string; zip: string } {
  const zip = zipOf(address), parts = address.replace(/\s*\b\d{5}(?:-\d{4})?$/, '').split(',').map((x) => x.trim()).filter(Boolean);
  const state = parts.length > 1 ? stateAt(parts[parts.length - 1]) : '';
  const town = (x: string) => wordsOf(codeAt(x) ? x.replace(/\S+$/, '') : x).join('');
  return { towns: parts.slice(1).map(town), state, zip };
}

/** Whose a numbered road is, when the words before its number say: US 44, State Road 44 (St Rd 44) and County Road 44 are three roads. */
const ownerOf = (front: string[]) => ['US', 'STATE', 'CO', 'I'].find((x) => front.includes(x)) || (/^ST (?:RD|HWY)$/.test(front.slice(-2).join(' ')) ? 'STATE' : '');

/** Do the words after a house number, as asked, name the street the lookup answered with? Its name must be the same, and
 *  its kind (Street, Avenue) when both have one. An Old or a Business in the answer must be in the address, and a North or
 *  South in the address must be in the answer. A suite, or a building's name, may come after. */
function onStreet(w: string[], c: NonNullable<CensusMatch['addressComponents']>): boolean {
  const marks = [...wordsOf(c.preQualifier), ...wordsOf(c.suffixQualifier)];   // the Old in Old Hwy 99, the Bus in US Hwy 80 Bus
  if (!marks.every((x) => w.includes(x))) return false;
  const front = [...marks, ...wordsOf(c.preType)], its = wordsOf(c.streetName), road = its.findIndex((x) => !KINDS.has(x) && !IN_FRONT.has(x));
  if (road > 0 && /^\d/.test(its[road])) front.push(...its.splice(0, road));   // US Hwy 101, given whole as the name
  const name = its.filter((x, i) => i || x !== 'THE').join(''), kind = wordsOf(c.suffixType).pop() || front[front.length - 1] || '';
  const ways: string[] = [];
  for (let i = 0; name && i < w.length; i++) {
    let j = i, said = '';
    while (j < w.length && said.length < name.length) said += w[j++];
    if (said === name) {
      // State Road 44 and County Road 44 are two roads; SR 44, State Road 44 and State Route 44 are one
      const mine = /^\d/.test(name) ? ownerOf(w.slice(0, i)) : '', owner = mine && ownerOf(front);
      if (owner && mine !== owner) return false;
      const asked = KINDS.has(w[j]) ? w[j++] : i && KINDS.has(w[i - 1]) ? w[i - 1] : '';   // Olive Ave, or Highway 101
      if (asked && KINDS.has(kind) && asked !== kind && !owner) return false;
      if (WAY.test(w[j] || '')) ways.push(w[j++]);
      if (w[j] && !marks.includes(w[j]) && (KINDS.has(w[j]) || (!asked && !UNIT.test(w[j])))) return false;   // Olive Grove Ave isn't Olive
      const theirs = [...wordsOf(c.preDirection), ...wordsOf(c.suffixDirection)];
      return !ways.length || (theirs.length > 0 && theirs.every((x) => ways.includes(x)));
    }
    if (WAY.test(w[i])) ways.push(w[i]);
    else if (!KINDS.has(w[i]) && !IN_FRONT.has(w[i]) && !front.includes(w[i])) return false;
  }
  return false;
}

/** Is it the same address: the house number, the street, and the place? The ZIP code settles the place. With another ZIP
 *  code, or none typed, the town and the state must both be the same; and a ZIP code from another part of the state (its
 *  first three numbers) is another place: big towns have the same street twice. Pure. */
export function sameAddress(m: CensusMatch, address: string): boolean {
  const c = m?.addressComponents || {}, number = digits(String(m?.matchedAddress ?? '').trim().split(/\s/)[0]);
  // a range (123-125 E Olive Ave) is answered with either end; 41-17 Main St is one house in Queens
  const isIt = (x: string) => { const [a, b] = x.split('-').map(digits); return !!number && (digits(x) === number || (!!b && a.length === b.length && +a <= +number && +number <= +b)); };
  const street = address.split(',').some((line) => {
    const said = line.toUpperCase().replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1-').replace(/\bONE\b/, '1').split(/\s+/).filter(Boolean);
    return said.some((x, i) => /\d/.test(x) && isIt(x) && onStreet(wordsOf(said.slice(i + 1).join(' ').replace(/^\d\/\d /, '')), c));
  });
  if (!street) return false;
  const { towns, state, zip } = whereIn(address), theirs = String(c.zip || ''), town = wordsOf(c.city).join('');
  if (zip && zip === theirs) return true;
  return !!state && state === String(c.state || '').toUpperCase() && !!town && towns.includes(town) && (!zip || zip.slice(0, 3) === theirs.slice(0, 3));
}

/** The Census lookup's answer. An address with no East or West in it, where the street has both, comes back
 *  as two places a mile apart: a pin on the wrong one would send customers there, so that is `several`,
 *  unless the ZIP code settles it. */
function censusSpot(answer: { result?: { addressMatches?: unknown } } | null, address: string): Spot | { error: string } {
  const matches = answer?.result?.addressMatches as CensusMatch[] | undefined;
  if (!Array.isArray(matches) || matches.some((m) => !m?.matchedAddress || !m.addressComponents)) return { error: 'lookup_failed' };
  const all = matches.filter((m) => sameAddress(m, address)), zip = zipOf(address);
  if (!all.length) return { error: 'not_found' };
  const inZip = all.filter((m) => zip && String(m?.addressComponents?.zip || '') === zip);
  const spots = (inZip.length ? inZip : all).map((m) => spotOf(m?.coordinates?.y, m?.coordinates?.x));
  const first = spots[0];
  if (!first || spots.some((p) => !p)) return { error: 'lookup_failed' };
  const metres = (p: Spot) => Math.hypot(p.lat - first.lat, (p.lon - first.lon) * Math.cos(first.lat * Math.PI / 180)) * 111_320;
  return spots.some((p) => metres(p!) > 150) ? { error: 'several' } : first;   // both sides of one street are one place
}

/** Where an address is, or why that isn't known. A US address is looked up with the US Census Bureau's free lookup,
 *  sent the address and nothing else; any other with OpenStreetMap's, which refuses our server (builder item 749:
 *  the live note, Dec 21, said lookup_403). `not_found` only when the lookup answered and doesn't know the address;
 *  `several` when it fits two places; turned away is `lookup_403` (its number), no answer `lookup_failed`. */
export async function findAddress(address: string, fetcher: typeof fetch = guarded, country = ''): Promise<Spot | { error: string }> {
  const q = String(address || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!q) return { error: 'not_found' };
  // PR 703 review S4: the location's country, so a street that exists elsewhere isn't pinned there. None named is the US (lib/serializer.ts)
  const cc = String(country || 'US').trim().toUpperCase(), census = CENSUS_KNOWS.test(cc);
  const ask = census
    ? `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?address=${encodeURIComponent(q.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))}&benchmark=Public_AR_Current&format=json`
    : `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=0${/^[A-Z]{2}$/.test(cc) ? `&countrycodes=${cc.toLowerCase()}` : ''}&q=${encodeURIComponent(q)}`;
  // With no ZIP code and no state in it, no answer could be trusted (there is a Main St in every state), so it isn't asked for:
  // several places fit. Something typed there that isn't a US one (Ontario M5H 2N2) is an address it doesn't know.
  if (census && !whereIn(q).zip && !whereIn(q).state) return { error: /,[^,]*\d[^,]*$/.test(q) ? 'not_found' : 'several' };
  try {
    const r = await fetcher(ask, { headers: { 'User-Agent': census ? WHO : UA, Accept: 'application/json' }, signal: AbortSignal.timeout(LIMIT_MS) });
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      // the Census lookup answers 400 to an address it can't read, one past 100 letters: asking again wouldn't help
      return { error: census && r.status === 400 ? 'not_found' : `lookup_${r.status}` };
    }
    const j = await r.json().catch(() => null);
    if (census) return censusSpot(j, q);
    return Array.isArray(j) ? spotOf(j[0]?.lat, j[0]?.lon) || { error: 'not_found' } : { error: 'lookup_failed' };
  } catch { return { error: 'lookup_failed' }; }
}

/** The map picture for an address: found, its tiles fetched (three at a time, 8 seconds each,
 *  2 MB at most each), put together with the pin, as a PNG. When it can't be, why: the lookup's reason, or
 *  the tiles' the same way (`tiles_403` refused, `tiles_failed` no answer, `tiles` not a picture). */
export async function drawPlaceMap(address: string, fetcher: typeof fetch = guarded, country = ''): Promise<{ png: Uint8Array; lat: number; lon: number } | { error: string }> {
  const at = await findAddress(address, fetcher, country);
  if ('error' in at) return at;
  const frame = mapFrame(at.lon, at.lat);
  const got: Array<{ width: number; height: number; rgba: Uint8Array } | null> = new Array(frame.tiles.length).fill(null);
  let why = '';   // once one is refused or doesn't come, the rest aren't asked for
  for (let i = 0; i < frame.tiles.length && !why; i += 3) {
    await Promise.all(frame.tiles.slice(i, i + 3).map(async (t, j) => {
      try {
        const r = await fetcher(`https://tile.openstreetmap.org/${MAP_ZOOM}/${t.x}/${t.y}.png`, { headers: { 'User-Agent': UA, Accept: 'image/png' }, signal: AbortSignal.timeout(LIMIT_MS) });
        if (!r.ok) { why = `tiles_${r.status}`; await r.body?.cancel().catch(() => {}); return; }
        const b = new Uint8Array(await r.arrayBuffer());
        if (b.length <= 2 * 1024 * 1024) got[i + j] = await decodePng(b);
      } catch { why ||= 'tiles_failed'; }
    }));
  }
  // PR 703 review S5: every tile, or none kept: a half-grey map was saved once and never drawn again
  if (got.some((t) => !t)) return { error: why || 'tiles' };
  const { encodePng } = await import('./icon_png.ts');   // loaded only when a map is drawn (the cold start budget)
  return { png: await encodePng(MAP_W, MAP_H, composeMap(frame, got)), lat: at.lat, lon: at.lon };
}
