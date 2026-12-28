// ── Builder item 554: a client's own brand font, kept and fetched ───────────────
// The files live in the one private media bucket under fonts/<site>/<random>.<ext>, never listed
// with the owner's photos; presence_settings.own_fonts (migration 0390) says which family each is.
// An upload rides the Styles save (PUT /dev/customization, routes/dev.ts), so only the people who
// may restyle the site can add or remove one. lib/own_fonts.ts holds the rules.
import { BUCKET } from './media.ts';
import { svc, savedAfterAll } from './db.ts';
import { noteLeftBehind } from './undo_left.ts';
import { normalizeOwnFonts, familyName, cssName, fontKind, FONT_MIME, MAX_FONT_BYTES, MAX_OWN_FONTS, FONT_TYPE_WORDS, type OwnFont, type FontWeight } from './own_fonts.ts';

const SB_URL = Deno.env.get('SUPABASE_URL') || '';
const SB_SERVICE = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const auth = () => ({ Authorization: `Bearer ${SB_SERVICE}`, apikey: SB_SERVICE });

export type Put = (path: string, bytes: Uint8Array, type: string) => Promise<boolean>;
export type Remove = (paths: string[]) => Promise<boolean>;
const putObject: Put = async (path, bytes, type) => {
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, { method: 'POST', headers: { ...auth(), 'Content-Type': type, 'x-upsert': 'false' }, body: bytes as unknown as BodyInit }).catch(() => null);
  if (r) await r.body?.cancel().catch(() => {});
  return !!r?.ok;
};
const removeObjects: Remove = async (paths) => {
  const mine = paths.filter((p) => p.startsWith('fonts/') && !p.includes('..'));
  if (!mine.length) return true;
  const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}`, { method: 'DELETE', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: mine }) }).catch(() => null);
  if (r) await r.body?.cancel().catch(() => {});
  return !!r?.ok;
};

/** A link to one of the site's font files that lasts an hour, for the builder's own pages; null when the store said no. */
export async function fontLink(path: string, ttl = 3600): Promise<string | null> {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/sign/${BUCKET}/${path}`, { method: 'POST', headers: { ...auth(), 'Content-Type': 'application/json' }, body: JSON.stringify({ expiresIn: ttl }) });
    const j = await r.json().catch(() => null);
    return j?.signedURL ? `${SB_URL}/storage/v1${j.signedURL}` : null;
  } catch { return null; }
}
/** A font file's bytes, for the publish to copy to the site; null when it couldn't be read. */
export async function fontBytes(path: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/${BUCKET}/${path}`, { headers: auth() });
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  } catch { return null; }
}

type Stored = { fonts: OwnFont[]; at: string | null; row: boolean };
/** The site's own families, and when its settings were last saved; null when they couldn't be read. */
async function stored(siteId: string): Promise<Stored | null> {
  const r = await svc(`presence_settings?site_id=eq.${siteId}&select=own_fonts,updated_at&limit=1`).catch(() => null);
  if (!r || !r.ok) return null;
  const row = (Array.isArray(r.json) ? r.json[0] : null) as { own_fonts?: unknown; updated_at?: string } | null | undefined;
  return { fonts: normalizeOwnFonts(row?.own_fonts), at: row?.updated_at || null, row: !!row };
}
/** The site's own families, as stored. */
export const readOwnFonts = async (siteId: string): Promise<OwnFont[] | null> => (await stored(siteId))?.fonts ?? null;

type Change = { fonts: OwnFont[]; drop: string[] };   // the list after the change, and the files it no longer names
/** Lay a change over the site's fonts as they stand. It's written only if the settings haven't been saved since they
 *  were read; if they have, it's laid again over what's there now. Builder 852: two fonts added at the same time both
 *  read the list before either had saved, so the second save wrote over the first. */
async function changeFonts(siteId: string, now: Stored | null, change: (fonts: OwnFont[]) => Change | FontAnswer, remove: Remove): Promise<FontAnswer> {
  for (let n = 0; now && n < 8; n++, now = await stored(siteId)) {
    const next = change(now.fonts);
    if ('ok' in next) return next;
    // always later than the save it was read from, so two saves in one millisecond still tell apart
    const body = { own_fonts: next.fonts, updated_at: new Date(Math.max(Date.now(), (Date.parse(now.at || '') || 0) + 1)).toISOString() };
    const w = await (now.row
      ? svc(`presence_settings?site_id=eq.${siteId}&updated_at=${now.at ? 'eq.' + encodeURIComponent(now.at) : 'is.null'}&select=site_id`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) })
      : svc('presence_settings?on_conflict=site_id&select=site_id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' }, body: JSON.stringify({ site_id: siteId, ...body }) })).catch(() => null);
    if (!w?.ok) {
      // builder item 1239: the list can have saved though the answer was an error, or never came
      const list = (fonts: OwnFont[]) => JSON.stringify(fonts.map((f) => [f.id, f.family, f.css, f.files['400']?.path, f.files['700']?.path]));
      const saved = await savedAfterAll(w || {}, `presence_settings?site_id=eq.${siteId}&select=own_fonts&limit=1`, (r) => list(normalizeOwnFonts((r.json as Array<{ own_fonts?: unknown }>)[0]?.own_fonts)) === list(next.fonts));
      if (saved === null) return { ok: false, status: 502, error: 'cannot_tell', message: 'We can’t tell whether that saved. Reload the page to see your fonts.' };
      if (!saved) break;
    } else if (!Array.isArray(w.json) || !w.json.length) continue;   // saved by someone else in between
    if (next.drop.length) await remove(next.drop);
    return { ok: true, fonts: next.fonts };
  }
  return { ok: false, status: 502, error: 'write_failed', message: 'That didn’t save. Nothing was changed.' };
}
const b64 = (s: string): Uint8Array | null => {
  try { const bin = atob(s.replace(/^data:[^,]*,/, '').replace(/\s+/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; } catch { return null; }
};

export type FontAnswer = { ok: true; fonts: OwnFont[] } | { ok: false; status: number; error: string; message: string };
/** Add one file of a family (its regular or its bold), or take a family away. `body` is the Styles save's:
 *  { own_font: { family, weight: '400' | '700', data: base64, licence: true } } or { remove_own_font: id }. */
export async function saveOwnFont(siteId: string, body: Record<string, unknown>, deps: { put?: Put; remove?: Remove } = {}): Promise<FontAnswer> {
  const put = deps.put || putObject, remove = deps.remove || removeObjects;
  const now = await stored(siteId);
  if (!now) return { ok: false, status: 503, error: 'unavailable', message: 'Your own fonts need a database update first. Nothing was changed.' };
  if ('remove_own_font' in body) {
    return changeFonts(siteId, now, (fonts) => {
      const gone = fonts.find((f) => f.id === String(body.remove_own_font));
      return gone ? { fonts: fonts.filter((f) => f !== gone), drop: Object.values(gone.files).map((x) => x!.path) } : { ok: true, fonts };
    }, remove);
  }
  const o = (body.own_font && typeof body.own_font === 'object' ? body.own_font : {}) as Record<string, unknown>;
  const family = familyName(o.family);
  if (!family) return { ok: false, status: 422, error: 'bad_family', message: 'Give the font its name: letters, numbers and spaces, like Acme Sans.' };
  if (o.licence !== true) return { ok: false, status: 422, error: 'licence', message: 'Tick that the business may use this font on its website. A font’s licence says so.' };
  const weight: FontWeight = String(o.weight) === '700' ? '700' : '400';
  const bytes = typeof o.data === 'string' ? b64(o.data) : null;
  if (!bytes || !bytes.length) return { ok: false, status: 422, error: 'no_file', message: 'Choose the font’s file.' };
  if (bytes.length > MAX_FONT_BYTES) return { ok: false, status: 413, error: 'too_large', message: `That file is too big. ${FONT_TYPE_WORDS}` };
  const ext = fontKind(bytes);
  if (!ext) return { ok: false, status: 415, error: 'not_a_font', message: `That file isn’t a font this site can use. ${FONT_TYPE_WORDS}` };
  const path = `fonts/${siteId}/${crypto.randomUUID()}.${ext}`, id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  const add = (fonts: OwnFont[]): Change | FontAnswer => {
    const same = fonts.find((f) => f.family.toLowerCase() === family.toLowerCase());
    if (!same && fonts.length >= MAX_OWN_FONTS) return { ok: false, status: 409, error: 'full', message: `A site can have ${MAX_OWN_FONTS} fonts of its own. Remove one first.` };
    const old = same?.files[weight]?.path;
    const font: OwnFont = same ? { ...same, files: { ...same.files, [weight]: { path, ext } } } : { id, family, css: cssName(family), files: { [weight]: { path, ext } } };
    return { fonts: same ? fonts.map((f) => (f === same ? font : f)) : [...fonts, font], drop: old ? [old] : [] };
  };
  const room = add(now.fonts);
  if ('ok' in room) return room;   // no room: said before the file goes up
  if (!(await put(path, bytes, FONT_MIME[ext]))) return { ok: false, status: 502, error: 'write_failed', message: 'The file didn’t save. Please try again.' };
  const saved = await changeFonts(siteId, now, add, remove);
  if (!saved.ok) await (saved.error === 'cannot_tell' ? noteLeftBehind('a font file', `the answer about a font was lost, so ${path} may be one that no site names`) : remove([path]));
  return saved;
}

/** The builder's canvas and Preview are drawn inside the app, where a site's /fonts/own/ files don't
 *  exist: point each one the page names at a link to the private copy that lasts an hour. A page that
 *  names none comes back as it was, with nothing read. */
export async function withOwnFontLinks(html: string, siteId: string): Promise<string> {
  if (typeof html !== 'string' || !html.includes('url(/fonts/own/')) return html;
  const fonts = (await readOwnFonts(siteId)) || [];
  let out = html;
  for (const f of fonts) for (const w of ['400', '700'] as const) {
    const file = f.files[w];
    if (!file) continue;
    const at = `url(/fonts/own/${f.id}-${w}.${file.ext})`;
    if (!out.includes(at)) continue;
    const link = await fontLink(file.path);
    if (link) out = out.replaceAll(at, `url(${link})`);
  }
  return out;
}
