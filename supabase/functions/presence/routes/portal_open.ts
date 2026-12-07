// ── The portal's Home in one read (builder list item 406) ──
//   GET /portal/context?with=projects,feed,notifications,ask,stats,thumb,billing,documents,reports,pages,book,each_project
// A known client's visit to Home asked the server 14 things, one call each (Dec 7 2026, with one
// project, and one more per project): each its own sign-in check and, once a day per address,
// its own "may I?" check before it, and on a phone connection each a chance to stall. This is
// GET /portal/context's answer with `parts` beside it: for each read asked for, what that read
// alone answers ({ status, body }), under the address the page reads it at, so the page takes it
// in place of asking. A name it doesn't know is left out, and the page reads that one on its
// own; so does every read when an older server answers without parts.
//
// Each part is answered by the router itself (index.ts route_, handed in as `dispatch`) with the
// caller's own headers, so it meets every gate its own call meets: the sign-in, the seat, the
// plan, a preview, a reviewer's or a Designer's limits, a part of the portal the studio turned
// off. Nothing is decided twice in two places (the editor's ?with=, routes/site_open.ts, repeats
// the gates instead). The sign-in and the seat are kept per token for a minute (_shared/auth.ts,
// lib/who_asks.ts), so the parts add no sign-in reads.
//
// Left out on purpose: the domain card's read, which asks the hosting company live (Home would
// wait for it), and anything that writes.
import { json } from '../../_shared/http.ts';

type Cors = Record<string, string>;
export type Part = { status: number; body: unknown };

/** Each part, and the address its own read uses (client.html asks for exactly these). */
export const HOME_PARTS: Readonly<Record<string, string>> = {
  projects: '/client/projects',
  feed: '/portal/feed',
  notifications: '/client/notifications',
  ask: '/connections/ask',
  stats: '/client/website-stats',
  thumb: '/client/website-thumb',
  billing: '/client/billing',
  documents: '/client/documents',
  reports: '/client/reports',
  pages: '/client/portal-pages',
  book: '/client/book?open=1',
};
/** `each_project` adds each project's details (/client/projects/<id>) once the list is in, for this many at most. */
export const EACH_PROJECT_MAX = 8;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The request for one part: the caller's own address with the part's path and query in place of
 *  the context's, and the caller's own headers. */
export function partRequest(req: Request, path: string): Request {
  const u = new URL(req.url);
  const at = u.pathname.lastIndexOf('/presence');
  const [p, q] = path.split('?');
  u.pathname = (at >= 0 ? u.pathname.slice(0, at + '/presence'.length) : '') + p;
  u.search = q ? `?${q}` : '';
  return new Request(u, { method: 'GET', headers: req.headers });
}

export async function handlePortalOpen(req: Request, wanted: string, context: () => Promise<Response>, dispatch: (r: Request) => Promise<Response>, cors: Cors): Promise<Response> {
  const asked = new Set(wanted.split(',').map((n) => n.trim()));
  const names = Object.keys(HOME_PARTS).filter((n) => asked.has(n));
  const part = async (path: string): Promise<readonly [string, Part]> => {
    try {
      const res = await dispatch(partRequest(req, path));
      return [path, { status: res.status, body: await res.json().catch(() => null) }];
    } catch {
      return [path, { status: 500, body: { error: 'server_error', message: 'Something went wrong on our side — please try again in a moment.' } }];
    }
  };
  const projects = names.includes('projects') ? part(HOME_PARTS.projects) : null;
  // each project's details as soon as the list is in, beside the other parts
  const each = asked.has('each_project') && projects
    ? projects.then(([, p]) => {
      const list = p.status === 200 && p.body && Array.isArray((p.body as { data?: unknown }).data) ? (p.body as { data: unknown[] }).data : [];
      const ids = [...new Set(list.map((x) => String((x as { id?: unknown } | null)?.id ?? '')).filter((id) => UUID.test(id)))].slice(0, EACH_PROJECT_MAX);
      return Promise.all(ids.map((id) => part(`/client/projects/${id}`)));
    })
    : Promise.resolve([] as (readonly [string, Part])[]);
  const [ctx, first, rest, details] = await Promise.all([context(), projects, Promise.all(names.filter((n) => n !== 'projects').map((n) => part(HOME_PARTS[n]))), each]);
  if (!ctx.ok) return ctx;   // no context, no Home: the page goes the way it does today
  const body = await ctx.json();
  const parts: Record<string, Part> = Object.fromEntries([...(first ? [first] : []), ...rest, ...details]);
  return json({ ...body, parts }, ctx.status, { ...cors, 'Cache-Control': 'no-store' });
}
