// ── Which of the records you opened lately are gone (builder item 1063, Dec 27 2026) ──
// "Recent records" on Home and under Customers is kept in the browser, so a name stayed on it after its
// record was deleted, or went when an import was taken back. The page sends what its own list holds and
// gets back which of them no longer stand; it learns nothing about one that does. A read that fails says
// nothing about its kind: a name is never taken off on a guess. Its own file, so it loads when asked for.
import { json } from '../../_shared/http.ts';
import { svc, mustRows } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { studioMember } from '../agency/auth.ts';
import type { Principal } from '../../_shared/auth.ts';

const KINDS = ['client_id', 'contact', 'deal', 'project', 'client'] as const;   // the names a record's address uses; client is a website
const MOST = 30;   // five records, each named in a few ways

/** GET /crm/recent?of=contact:<id>,deal:<id>… → { gone: ['contact:<id>'] } */
export async function handleRecentRecords(req: Request, jwt: string, principal: Principal, cors: Record<string, string>): Promise<Response> {
  // whoever may open a record (routes/crm.ts isStudioSide, which would bring that whole file to Home's wake)
  const staff = principal.kind === 'staff' || principal.kind === 'system';
  if (!staff && !(await studioMember({ jwt, studioWant: principal.studioWant }).catch(() => null))) return json({ error: 'forbidden', message: 'Only your studio can open a client record.' }, 403, cors);
  const of: Record<string, string[]> = {};
  for (const x of (new URL(req.url).searchParams.get('of') || '').split(',').slice(0, MOST)) {
    const [kind, id] = x.split(':');
    if ((KINDS as readonly string[]).includes(kind) && UUID_RE.test(id || '')) (of[kind] ||= []).push(id.toLowerCase());
  }
  const ids = async (path: string, col: string) => new Set(mustRows(await svc(path), 'your recent records').map((r: any) => String(r[col] || '').toLowerCase()));
  const live = (table: string, l: string[]) => ids(`${table}?id=in.(${l.join(',')})&deleted_at=is.null&select=id&limit=${MOST}`, 'id');
  // a customer stands while a studio's link to them runs, or a deal made them one and nobody deleted them since
  const customers = async (l: string[]) => {
    const q = l.join(',');
    const [links, deals, put] = await Promise.all([
      ids(`presence_service_links?customer_client_id=in.(${q})&status=eq.active&select=customer_client_id&limit=1000`, 'customer_client_id'),
      ids(`presence_deals?converted_client_id=in.(${q})&deleted_at=is.null&select=converted_client_id&limit=1000`, 'converted_client_id'),
      ids(`presence_deleted_customers?client_id=in.(${q})&restored_at=is.null&select=client_id&limit=1000`, 'client_id'),
    ]);
    return new Set(l.filter((c) => links.has(c) || (deals.has(c) && !put.has(c))));
  };
  // an older entry names a customer by their website: it stands as they do, and a business of the studio's own stands by itself
  const websites = async (l: string[]) => {
    const rows = mustRows(await svc(`presence_sites?id=in.(${l.join(',')})&select=id,client_id&limit=${MOST}`), 'your recent records');
    const owned = rows.filter((r: any) => UUID_RE.test(String(r.client_id || ''))), there = owned.length ? await customers([...new Set(owned.map((r: any) => String(r.client_id).toLowerCase()))] as string[]) : new Set<string>();
    const listed = await ids(`presence_agency_clients?site_id=in.(${l.join(',')})&status=eq.active&select=site_id&limit=1000`, 'site_id');
    return new Set(rows.filter((r: any) => listed.has(String(r.id).toLowerCase()) || there.has(String(r.client_id || '').toLowerCase())).map((r: any) => String(r.id).toLowerCase()));
  };
  const stands: Record<string, (l: string[]) => Promise<Set<string>>> = {
    client_id: customers, client: websites,
    contact: (l) => live('presence_contacts', l), deal: (l) => live('presence_deals', l), project: (l) => live('presence_projects', l),
  };
  const gone: string[] = [];
  await Promise.all(Object.entries(of).map(async ([kind, l]) => {
    const there = await stands[kind](l).catch(() => null);
    if (there) for (const id of l) if (!there.has(id)) gone.push(`${kind}:${id}`);
  }));
  return json({ data: { gone } }, 200, cors);
}
