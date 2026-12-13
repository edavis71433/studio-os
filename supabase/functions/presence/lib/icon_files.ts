// ── The icons a publish puts at the site's root (builder item 528, Nov 30 2026) ──────────
// favicon.ico and apple-touch-icon.png, for whatever asks a site for them by those names (older
// Safari, link previews, bookmark and password tools, a phone saving the site to its home
// screen): the host answered favicon.ico with its own logo, on every client's site. Drawn from
// the owner's own icon picture when it is a PNG, else from the site's letter icon (favicon.svg,
// in the site's own colours) by lib/icon_png.ts. Every page that names no home-screen icon names
// this one. Only a publish draws them: the editor's preview has no use for them.
import { letterIconFiles, encodeIco, isPng } from './icon_png.ts';
import { iconPath } from './site_icon.ts';
import type { MediaManifestEntry } from './serializer.ts';

type FileMap = Record<string, string | Uint8Array>;
export const TOUCH_LINK = '<link rel="apple-touch-icon" href="/apple-touch-icon.png">';

/** Every page that names no home-screen icon names the site's own, after its tab icon (or at the
 *  end of its head). Pure. */
export function withTouchIcon(files: FileMap): FileMap {
  const out: FileMap = {};
  for (const [k, v] of Object.entries(files)) {
    if (typeof v !== 'string' || !k.endsWith('.html') || /rel="apple-touch-icon"/.test(v) || !v.includes('</head>')) { out[k] = v; continue; }
    const icon = /<link rel="icon"[^>]*>/.exec(v);
    out[k] = icon ? v.slice(0, icon.index + icon[0].length) + TOUCH_LINK + v.slice(icon.index + icon[0].length) : v.replace('</head>', () => `${TOUCH_LINK}</head>`);
  }
  return out;
}

/** The owner's own icon picture as a 180 pixel square PNG, when the picture they chose is a PNG:
 *  the storage's image service crops it and keeps its own kind (it can't turn a photo into a
 *  PNG). Null for any other picture, or when it can't be fetched. */
export async function ownerIconPng(icon: { variants?: Record<string, string> | null } | null | undefined, manifest: MediaManifestEntry[], fetchImpl: typeof fetch = fetch): Promise<Uint8Array | null> {
  const path = iconPath(icon || null);
  if (!path) return null;
  const m = manifest.find((e) => (e.variants || []).some((v) => '/' + String(v.output_path || '').replace(/^\//, '') === path));
  if (!m || !/\.png$/i.test(m.storage_path)) return null;
  const base = (Deno.env.get('SUPABASE_URL') || '').replace(/\/$/, '');
  const key = Deno.env.get('SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!base || !key) return null;
  const objectPath = m.storage_path.replace(/^presence-media\//, '');
  try {
    const r = await fetchImpl(`${base}/storage/v1/render/image/authenticated/presence-media/${objectPath}?width=180&height=180&resize=cover&format=origin&quality=90`, { headers: { Authorization: `Bearer ${key}`, apikey: key }, signal: AbortSignal.timeout(8000) });
    const b = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    return isPng(b) ? b : null;
  } catch { return null; }
}

/** favicon.ico and apple-touch-icon.png for a publish: the owner's PNG picture, else the letter
 *  icon. Nothing when neither can be drawn (the pages then name no home-screen icon). */
export async function rootIconFiles(files: FileMap, icon: { variants?: Record<string, string> | null } | null | undefined, manifest: MediaManifestEntry[], fetchImpl?: typeof fetch): Promise<Record<string, Uint8Array>> {
  const own = await ownerIconPng(icon, manifest, fetchImpl).catch(() => null);
  if (own) return { 'favicon.ico': encodeIco([{ size: 180, png: own }]), 'apple-touch-icon.png': own };
  const svg = files['favicon.svg'];
  const drawn = typeof svg === 'string' ? await letterIconFiles(svg).catch(() => null) : null;
  return drawn ? { 'favicon.ico': drawn.ico, 'apple-touch-icon.png': drawn.touch } : {};
}
