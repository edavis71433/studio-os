// ── Builder item 554: a client's own brand font, kept and fetched ───────────────
// The files live in the one private media bucket under fonts/<site>/<random>.<ext>, never listed
// with the owner's photos; presence_settings.own_fonts (migration 0390) says which family each is.
// An upload rides the Styles save (PUT /dev/customization, routes/dev.ts), so only the people who
// may restyle the site can add or remove one. lib/own_fonts.ts holds the rules.
import { BUCKET } from './media.ts';
import { svc } from './db.ts';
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

/** The site's own families, as stored. */
export async function readOwnFonts(siteId: string): Promise<OwnFont[] | null> {
  const r = await svc(`presence_settings?site_id=eq.${siteId}&select=own_fonts&limit=1`).catch(() => null);
  if (!r || !r.ok) return null;
  return normalizeOwnFonts((Array.isArray(r.json) ? r.json[0] : null)?.own_fonts);
}
async function writeOwnFonts(siteId: string, fonts: OwnFont[]): Promise<boolean> {
  const w = await svc('presence_settings?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, own_fonts: fonts }) }).catch(() => null);
  return !!w?.ok;
}
const b64 = (s: string): Uint8Array | null => {
  try { const bin = atob(s.replace(/^data:[^,]*,/, '').replace(/\s+/g, '')); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; } catch { return null; }
};

export type FontAnswer = { ok: true; fonts: OwnFont[] } | { ok: false; status: number; error: string; message: string };
/** Add one file of a family (its regular or its bold), or take a family away. `body` is the Styles save's:
 *  { own_font: { family, weight: '400' | '700', data: base64, licence: true } } or { remove_own_font: id }. */
export async function saveOwnFont(siteId: string, body: Record<string, unknown>, deps: { put?: Put; remove?: Remove } = {}): Promise<FontAnswer> {
  const put = deps.put || putObject, remove = deps.remove || removeObjects;
  const now = await readOwnFonts(siteId);
  if (!now) return { ok: false, status: 503, error: 'unavailable', message: 'Your own fonts need a database update first. Nothing was changed.' };
  if ('remove_own_font' in body) {
    const gone = now.find((f) => f.id === String(body.remove_own_font));
    if (!gone) return { ok: true, fonts: now };
    const left = now.filter((f) => f !== gone);
    if (!(await writeOwnFonts(siteId, left))) return { ok: false, status: 502, error: 'write_failed', message: 'That didn’t save. Nothing was changed.' };
    await remove(Object.values(gone.files).map((x) => x!.path));
    return { ok: true, fonts: left };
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
  const same = now.find((f) => f.family.toLowerCase() === family.toLowerCase());
  if (!same && now.length >= MAX_OWN_FONTS) return { ok: false, status: 409, error: 'full', message: `A site can have ${MAX_OWN_FONTS} fonts of its own. Remove one first.` };
  const path = `fonts/${siteId}/${crypto.randomUUID()}.${ext}`;
  if (!(await put(path, bytes, FONT_MIME[ext]))) return { ok: false, status: 502, error: 'write_failed', message: 'The file didn’t save. Please try again.' };
  const old = same?.files[weight]?.path;
  const font: OwnFont = same ? { ...same, files: { ...same.files, [weight]: { path, ext } } } : { id: crypto.randomUUID().replace(/-/g, '').slice(0, 16), family, css: cssName(family), files: { [weight]: { path, ext } } };
  const fonts = same ? now.map((f) => (f === same ? font : f)) : [...now, font];
  if (!(await writeOwnFonts(siteId, fonts))) { await remove([path]); return { ok: false, status: 502, error: 'write_failed', message: 'That didn’t save. Nothing was changed.' }; }
  if (old) await remove([old]);
  return { ok: true, fonts };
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
