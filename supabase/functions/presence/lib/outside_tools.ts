// ── Builder item 554: an outside tool the studio names for one site ─────────────
// Nothing from another company loads on a client's site by itself. Some businesses still need
// their own outside tool on the page: a salon's booking (Vagaro, Square, Booksy, GlossGenius),
// a restaurant's tables (Resy, Tock), a gym's class timetable, a donation box. The studio names
// a tool for one site (its name and the address its maker gives for showing it on a page), and
// an Outside tool section shows it there: a button first, and the tool itself only once the
// visitor presses it. Each named tool's address is added to that site's own safety rule (frame-src,
// lib/site_csp.ts), and the privacy page says which tools a page can open and that their own
// privacy policies apply. Only the studio names them (routes/content.ts); an owner picks among them.
// Builder item 290's own short list (YouTube, Vimeo, Google Maps, Calendly, OpenTable) can join
// this one when it is built; it is not built yet.
//
// Pure: no I/O, no clock.

/** One tool the studio named for this site. */
export interface OutsideTool { id: string; name: string; url: string }
/** The most tools one site may name. */
export const MAX_TOOLS = 6;

const s = (x: unknown, n: number) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const slug = (x: unknown) => String(x ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);

/** A tool's address, made safe: https only, a real host name (no address in numbers, no
 *  user or password), at most 500 characters; null when it can't be one. */
export function toolUrl(raw: unknown): string | null {
  const v = s(raw, 500);
  let u: URL;
  try { u = new URL(v); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[0-9.]+$/.test(host) || host.endsWith('.local') || host === 'localhost') return null;
  return u.href;
}

/** The stored list, made safe: each with a name and a good address, ids unique, at most six. */
export function normalizeTools(raw: unknown): OutsideTool[] {
  const out: OutsideTool[] = [];
  const ids = new Set<string>();
  for (const t of Array.isArray(raw) ? raw : []) {
    if (!t || typeof t !== 'object' || out.length >= MAX_TOOLS) continue;
    const name = s((t as { name?: unknown }).name, 40), url = toolUrl((t as { url?: unknown }).url);
    if (!name || !url) continue;
    let id = slug((t as { id?: unknown }).id) || slug(name) || 'tool';
    for (let n = 2; ids.has(id); n++) id = `${slug((t as { id?: unknown }).id) || slug(name) || 'tool'}-${n}`;
    ids.add(id);
    out.push({ id, name, url });
  }
  return out;
}

/** The origins the site's safety rule lets a page frame: one for each named tool. */
export function toolOrigins(tools: unknown): string[] {
  return [...new Set(normalizeTools(tools).map((t) => new URL(t.url).origin))].sort();
}

/** The button's words when the owner wrote none. */
export const openWords = (name: string) => `Open ${name}`;
/** The line under the button: what pressing it does, and whose rules apply. */
export const toolNote = (name: string) => `Pressing it shows ${name} here, from ${name}’s own website. ${name}’s own privacy policy applies to what you do in it.`;
