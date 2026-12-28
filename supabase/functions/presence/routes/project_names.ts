// ── Projects that still carry their deal's title (sales item 476, Dec 27 2026) ──
// A project started from a deal took the deal's title, the studio's own label, and its client reads
// that name in their portal and their emails. New ones take the client's name for the work
// (lib/client_words.ts projectNameForDeal). The ones made before keep theirs: nothing a client reads
// changes by itself. Projects shows the studio this list once, with the client's name beside each, and
// a press renames one through the project's own Rename (PATCH /projects/:id). Its own file, so it loads
// when it is asked for.
import { json } from '../../_shared/http.ts';
import { readAll, isReadFailed } from '../lib/db.ts';
import { proposalHeadline, sameName, workProposal } from '../lib/client_words.ts';
import { RESERVED_NAMES, readReservedJsonOrThrow, writeReservedJson } from '../lib/reserved_store.ts';
import { isStudioSide, studioDenied } from './projects.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

type Row = Record<string, any>;
/** Rows by their ids, a hundred to a read, so a long address is never refused. */
const byIds = async (ids: string[], path: (list: string) => string, order: string, what: string): Promise<Row[]> => {
  const parts: string[][] = [], all = [...new Set(ids)];
  for (let i = 0; i < all.length; i += 100) parts.push(all.slice(i, i + 100));
  return (await Promise.all(parts.map(async (p) => (await readAll<Row>(path(p.join(',')), { order, what })).rows))).flat();
};

/** GET /projects/names: the list and its count. POST: it was looked at, so it isn't shown again. */
export async function handleProjectNames(req: Request, jwt: string, site: SiteRow, principal: Principal, cors: Record<string, string>): Promise<Response> {
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  if (req.method === 'POST') {
    const saved = await writeReservedJson(site.id, RESERVED_NAMES.projectNames, { looked_at: new Date().toISOString() }, principal.email || String(principal.userId || ''));
    return saved ? json({ data: { looked: true } }, 200, cors) : json({ error: 'write_failed', message: 'That didn’t save. Try again in a moment.' }, 502, cors);
  }
  try {
    const looked = await readReservedJsonOrThrow(site.id, RESERVED_NAMES.projectNames) as Row | null;
    if (looked?.looked_at) return json({ data: { looked: true, count: 0, projects: [] } }, 200, cors);
    const { rows } = await readAll<Row>(`presence_projects?site_id=eq.${site.id}&deal_id=not.is.null&client_id=not.is.null&client_visible=is.true&deleted_at=is.null&select=id,name,deal_id,client_id,created_at`, { order: 'created_at.desc', what: 'the projects' });
    const deals = new Map((await byIds(rows.map((p) => String(p.deal_id)), (l) => `presence_deals?site_id=eq.${site.id}&id=in.(${l})&select=id,title`, 'id.asc', 'their deals')).map((d) => [String(d.id), d]));
    const carry = rows.filter((p) => sameName(p.name, String(deals.get(String(p.deal_id))?.title || '').slice(0, 200)));
    if (!carry.length) return json({ data: { looked: false, count: 0, projects: [] } }, 200, cors);
    const [customers, papers] = await Promise.all([
      byIds(carry.map((p) => String(p.client_id)), (l) => `clients?id=in.(${l})&select=id,name`, 'id.asc', 'their customers'),
      byIds(carry.map((p) => String(p.deal_id)), (l) => `presence_proposals?site_id=eq.${site.id}&deal_id=in.(${l})&deleted_at=is.null&status=in.(accepted,sent)&select=id,deal_id,title,status,page,line_items,created_at`, 'created_at.desc', 'their proposals'),
    ]);
    const named = new Map(customers.map((c) => [String(c.id), String(c.name || '').trim()]));
    const works = new Map(carry.map((p) => [String(p.deal_id), proposalHeadline(workProposal(papers.filter((x) => x.deal_id === p.deal_id) as any[]))]));
    const projects = carry.map((p) => {
      const work = works.get(String(p.deal_id)) || '', customer = named.get(String(p.client_id)) || '';
      return { id: String(p.id), name: String(p.name || ''), customer, theirs: work || customer, from: work ? 'proposal' : 'customer' };
    }).filter((p) => p.theirs && !sameName(p.name, p.theirs) && !sameName(p.name, p.customer));   // a title that is the client's own name for it is no secret
    return json({ data: { looked: false, count: projects.length, projects } }, 200, cors);
  } catch (e) {
    if (!isReadFailed(e) && String((e as Error)?.message) !== 'reserved_read_failed') throw e;
    return json({ error: 'read_failed', message: 'We couldn’t look at your projects’ names just now.' }, 502, cors);
  }
}
