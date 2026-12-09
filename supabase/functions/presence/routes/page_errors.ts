// ── Builder item 510: script errors from the app's own pages ──────────────────────────────
// page-errors.js, on every page of the app (shell.js loads it on the studio's pages; the client
// portal and the sign-in pages load it themselves), sends one page's script error here: which page,
// what it said, and where in which file. It is kept in ops_page_errors (migration 0500), beside the
// server's crash list (ops_errors), and the Health page lists both, newest first
// (routes/system.ts readRecentCrashes). Kept apart, so a browser that throws (an old phone, an
// add-on, a page left open over a release) never sounds the server's crash alarm.
//
// Nothing personal is kept: no person, no address, no link's query or token, no email, no long
// number, no id, and the words are cut short. One caller may send 20 an hour and everyone
// together 300 (lib/ratelimit.ts keeps neither address). The answer is always 204 with nothing
// in it, kept or not, so a page learns nothing from it and never waits on it.
import { svc } from '../lib/db.ts';
import { rateAllowBoth, clientIp } from '../lib/ratelimit.ts';
import { BUILD } from '../lib/build_stamp.ts';

export const PAGE_ERRORS_PER_CALLER_HOUR = 20;
export const PAGE_ERRORS_ALL_HOUR = 300;
export const PAGE_ERRORS_DAYS = 30;   // ops/retention.ts clears older ones
const MAX_BODY = 4096;

export interface PageErrorRow { page: string; what: string; source: string | null; line: number | null; col: number | null; kind: 'error' | 'rejection'; browser: string | null }

/** Words with nothing personal left in them: a link keeps its address and path but never its
 *  query or hash, and emails, ids, long numbers and long codes are replaced. Pure. */
export function scrubWords(s: unknown, max = 300): string {
  let t = String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ');
  t = t.replace(/\b(https?:\/\/[^\s?#'"<>]+)[?#][^\s'"<>]*/gi, '$1');
  t = t.replace(/[^\s@'"<>()[\]]+@[^\s@'"<>()[\]]+\.[a-z]{2,}/gi, '[email]');
  t = t.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]');
  // a link's token or a key: 24 or more letters and digits with two digits among them (a long
  // name in the code, "renderProjectMilestones", has none and stays)
  t = t.replace(/(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\d[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}(?![A-Za-z0-9_-])/g, '[code]');
  t = t.replace(/\+?\d[\d ().-]{4,}\d/g, (m) => (m.replace(/\D/g, '').length >= 6 ? '[number]' : m));
  return t.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** The page, by its path alone: "/crm.html", "/portal". A portal's short name is a studio's own
 *  words, so "/portal/<name>" is kept as "/portal/…". '' when it isn't a path. Pure. */
export function cleanPage(p: unknown): string {
  const s = String(p ?? '').split(/[?#]/)[0];
  if (!/^\/[A-Za-z0-9._/-]{0,119}$/.test(s)) return '';
  if (/^\/portal\/./.test(s)) return '/portal/…';
  return scrubWords(s, 80);
}

/** The file a script error came from: its path on the app's own address ("/v/1a2b/shell.js"),
 *  or the host and path of any other http(s) address. Browser add-ons, blobs and data are never
 *  kept (page-errors.js drops those reports before sending). Pure. */
export function cleanSource(s: unknown): string {
  const raw = String(s ?? '').trim();
  if (!raw) return '';
  if (raw.startsWith('/')) return scrubWords(raw.split(/[?#]/)[0].slice(0, 160), 160);
  let u: URL; try { u = new URL(raw); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  return scrubWords((u.host + u.pathname).slice(0, 160), 160);
}

/** A report as it may be kept, or null when it says nothing usable. Pure. */
export function cleanReport(b: unknown): PageErrorRow | null {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const o = b as Record<string, unknown>;
  const page = cleanPage(o.page);
  const what = scrubWords(o.message, 300);
  if (!page || !what) return null;
  const whole = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 0 && n < 10_000_000 ? n : null; };
  const browser = String(o.browser ?? '').replace(/[^A-Za-z0-9 .]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return { page, what, source: cleanSource(o.source) || null, line: whole(o.line), col: whole(o.col), kind: o.kind === 'rejection' ? 'rejection' : 'error', browser: browser || null };
}

/** POST /page-error: no session needed (the sign-in pages report too). Always 204. */
export async function handlePageError(req: Request, cors: Record<string, string>): Promise<Response> {
  const done = () => new Response(null, { status: 204, headers: cors });
  try {
    if (Number(req.headers.get('content-length') || 0) > MAX_BODY) return done();
    const text = await req.text();
    if (!text || text.length > MAX_BODY) return done();
    let body: unknown = null;
    try { body = JSON.parse(text); } catch { return done(); }
    const row = cleanReport(body);
    if (!row) return done();
    const allowed = await rateAllowBoth({ bucket: `page_errors:${clientIp(req)}`, max: PAGE_ERRORS_PER_CALLER_HOUR }, { bucket: 'page_errors:all', max: PAGE_ERRORS_ALL_HOUR }, 3600);
    if (!allowed) return done();
    await svc('ops_page_errors', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ...row, version: BUILD }) }).catch(() => null);
  } catch { /* the report of an error never makes one */ }
  return done();
}

/** The newest page errors, as the Health page's crash list shows a row. [] when none or before 0500. */
export async function readRecentPageErrors(limit = 10): Promise<Array<{ what: string; said: string; at: string }>> {
  const n = Math.max(1, Math.min(50, limit));
  const r = await svc(`ops_page_errors?select=page,what,source,line,kind,created_at&order=created_at.desc&limit=${n}`).catch(() => null);
  if (!r || !r.ok || !Array.isArray(r.json)) return [];
  return (r.json as Array<{ page?: string; what?: string; source?: string | null; line?: number | null; kind?: string; created_at?: string }>).map((x) => ({
    what: `Page ${String(x.page || '').slice(0, 80)}${x.kind === 'rejection' ? ' (a promise)' : ''}`,
    said: `${String(x.what || '').slice(0, 300)}${x.source ? ` · ${String(x.source).slice(0, 160)}${x.line ? `:${x.line}` : ''}` : ''}`,
    at: String(x.created_at || ''),
  }));
}
