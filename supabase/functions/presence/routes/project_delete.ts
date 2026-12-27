// ── What is on a project, deleting one, and bringing it back (builder item 954, Dec 22 2026) ──
// A project made by mistake could be neither hidden from the client nor taken away. Delete is one
// column on one row (deleted_at): its files, OKs, messages, steps and invoices stay exactly as they
// are, and Undo, or Restore in Recently deleted, puts it back. Two things that point at it follow: its
// deal, so Start building can make another, and the link that puts it in the client's portal, unless
// it is their only one (that link is also what keeps them on Customers). Its own file, so it loads
// when it is asked for and not at every wake (tests/presence/cold_start_size_505_test.mjs).
import { json } from '../../_shared/http.ts';
import { svc, mustRows, mustCount, isReadFailed } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { tableMissing } from '../lib/table_missing.ts';
import { shownProjects } from '../lib/service_bridge.ts';
import { shapeClientConversations } from '../lib/inbox_feed.ts';
import { openDeletion } from '../lib/deleted_customer.ts';
import { isStudioSide, studioDenied } from './projects.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

type Cors = Record<string, string>;
const KEEP_DAYS = 30;   // Recently deleted lists the last 30 days (routes/sales.ts DELETED_DAYS)
const read = async (path: string, what: string) => mustRows(await svc(path).catch(() => null), what);
const write = (path: string, body: Record<string, unknown>) =>
  svc(path, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) }).catch(() => null);
const wrote = (r: { ok?: boolean; json?: unknown } | null) => (r && r.ok && Array.isArray(r.json) ? r.json.length : 0);
const notHere = (cors: Cors) => json({ error: 'not_found', message: 'That project isn’t here. It may have been deleted already.' }, 404, cors);
/** A read that failed stops the step, said in words: it is never "nothing on it" or "nobody's". */
const orSay = (cors: Cors, words: string, step: () => Promise<Response>): Promise<Response> =>
  step().catch((e) => { if (!isReadFailed(e)) throw e; return json({ error: 'read_failed', message: words }, 502, cors); });

const projectOf = async (siteId: string, id: string, gone: boolean) => UUID_RE.test(id)
  ? (await read(`presence_projects?id=eq.${id}&site_id=eq.${siteId}&deleted_at=${gone ? 'not.is.null' : 'is.null'}&select=id,name,client_id,deal_id&limit=1`, 'the project'))[0] || null
  : null;
/** The link that puts this project in its client's portal, and that client's other running links with this studio. */
async function linksOf(siteId: string, id: string): Promise<{ link: any | null; others: any[] }> {
  const link = (await read(`presence_service_links?project_id=eq.${id}&agency_site_id=eq.${siteId}&select=id,customer_client_id,status&limit=1`, 'whose it is'))[0] || null;
  const others = link ? await read(`presence_service_links?agency_site_id=eq.${siteId}&customer_client_id=eq.${link.customer_client_id}&status=eq.active&project_id=neq.${id}&select=id,project_id&limit=200`, 'their other projects') : [];
  return { link, others };
}
const setLink = (ids: string[], status: 'active' | 'ended') => write(`presence_service_links?id=in.(${ids.join(',')})&select=id`, { status });

/** GET /projects/:id/contents — what Delete's box says is on it: files, things asked for (OKs and questions),
 *  messages, steps, and its deal's invoices. */
export async function handleProjectContents(jwt: string, site: SiteRow, principal: Principal, id: string, cors: Cors): Promise<Response> {
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  return orSay(cors, 'We couldn’t check what’s on this project just now. Try again in a moment.', async () => {
    const p = await projectOf(site.id, id, false);
    if (!p) return notHere(cors);
    // an invoice hangs on a deal, never on a project: the deal it came from, or one that points at it
    const deals = (await read(`presence_deals?site_id=eq.${site.id}&or=(created_project_id.eq.${id}${p.deal_id ? `,id.eq.${p.deal_id}` : ''})&select=id&limit=50`, 'its deal')).map((d) => String(d.id));
    const count = (table: string, more = '') => mustCount(`${table}?project_id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null${more}`);
    const [files, oks, questions, messages, steps, invoices, said] = await Promise.all([
      count('presence_deliverables'), count('presence_approvals', '&status=neq.superseded'), count('presence_surveys'),
      count('presence_project_messages'), count('presence_tasks'),
      deals.length ? mustCount(`presence_invoices?site_id=eq.${site.id}&deal_id=in.(${deals.join(',')})&status=neq.void&payment_for=is.null&deleted_at=is.null`) : 0,
      read(`presence_project_events?project_id=eq.${id}&site_id=eq.${site.id}&kind=in.(message,approval_decided,client_upload,task_done)&select=project_id,kind,detail,created_at,client_visible&order=created_at.desc&limit=100`, 'what they last said'),
    ]);
    // builder item 1039: what they sent and nobody has answered leaves Needs reply with the project, by the Inbox's own rule
    const talk = shapeClientConversations(said).get(id), waiting = talk?.needsReply ? { messages: talk.asks.messages, newest: talk.asks.newest } : null;
    return json({ data: { files, asks: oks + questions, messages, steps, invoices, waiting } }, 200, cors);
  });
}

/** DELETE /projects/:id */
export async function handleProjectDelete(jwt: string, site: SiteRow, principal: Principal, id: string, cors: Cors): Promise<Response> {
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const failed = 'We couldn’t delete that project just now. Try again in a moment.';
  return orSay(cors, failed, async () => {
    const p = await projectOf(site.id, id, false);
    if (!p) return notHere(cors);
    // all of it read before anything is written
    const { link, others } = await linksOf(site.id, id);
    const running = await shownProjects(others.map((l) => l.project_id), site.id, true);
    const done = await write(`presence_projects?id=eq.${id}&site_id=eq.${site.id}&deleted_at=is.null&select=id`, { deleted_at: new Date().toISOString() });
    if (!done?.ok) return json({ error: 'write_failed', message: failed }, 502, cors);
    if (!wrote(done)) return notHere(cors);
    // what follows is tidying: a deal still pointing at it starts a new one all the same (ensureProjectForDeal),
    // and every page that reads the link asks whether its project is there
    await write(`presence_deals?created_project_id=eq.${id}&site_id=eq.${site.id}&select=id`, { created_project_id: null });
    if (link?.status === 'active' && running.length) {
      await setLink([link.id], 'ended');
      // two deletes at once could each have counted on the other's: the last link stays, and they stay a customer
      const left = await svc(`presence_service_links?agency_site_id=eq.${site.id}&customer_client_id=eq.${link.customer_client_id}&status=eq.active&select=id&limit=1`).catch(() => null);
      if (left?.ok && Array.isArray(left.json) && !left.json.length) await setLink([link.id], 'active');
    }
    return json({ data: { deleted: true, id, name: String(p.name || ''), days: KEEP_DAYS } }, 200, cors);
  });
}

/** POST /projects/:id/restore — Undo, and Recently deleted's Restore. */
export async function handleProjectRestore(jwt: string, site: SiteRow, principal: Principal, id: string, cors: Cors): Promise<Response> {
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const failed = 'We couldn’t bring that project back just now. Try again in a moment.';
  const notListed = () => json({ error: 'not_found', message: 'That project isn’t in Recently deleted. Refresh to see what’s there.' }, 404, cors);
  return orSay(cors, failed, async () => {
    const p = await projectOf(site.id, id, true);
    if (!p) return notListed();
    const { link, others } = await linksOf(site.id, id);
    const ended = !!link && link.status !== 'active';
    // A customer with no running link was deleted too (routes/customers.ts): theirs come back with them. Unless they are
    // gone for good: their account closed, or their 30 days ended. Nobody is there to restore then, and the project is the
    // studio's own, so it comes back by itself (sales item 501): hidden from them, with their link left as it is, since a
    // running one is what makes somebody a customer who is written to.
    const alone = ended && !others.length;
    if (alone && (await openDeletion(site.id, String(link.customer_client_id)))) {
      const c = (await read(`clients?id=eq.${link.customer_client_id}&select=name,email&limit=1`, 'their name'))[0];
      const who = String(c?.name || c?.email || '').trim() || 'Its customer';
      return json({ error: 'customer_deleted', message: `${who} is in Recently deleted too. Restore them first, then this project.` }, 409, cors);
    }
    // the link first: a project back on Projects but missing from their portal would look restored and not be
    const joins = ended && !alone;
    if (joins && !wrote(await setLink([link.id], 'active'))) return json({ error: 'write_failed', message: failed }, 502, cors);
    const back = await write(`presence_projects?id=eq.${id}&site_id=eq.${site.id}&deleted_at=not.is.null&select=id`, { deleted_at: null, ...(alone ? { client_visible: false } : {}) });
    if (!back?.ok) { if (joins) await setLink([link.id], 'ended'); return json({ error: 'write_failed', message: failed }, 502, cors); }
    if (!wrote(back)) return notListed();
    if (p.deal_id) await write(`presence_deals?id=eq.${p.deal_id}&site_id=eq.${site.id}&created_project_id=is.null&select=id`, { created_project_id: id });   // unless it started another since
    // a link kept only because it was their last one (its project is deleted) isn't needed now
    const running = others.length ? await shownProjects(others.map((l) => l.project_id), site.id, true).catch(() => null) : null;
    const spare = running ? others.filter((l) => !running.includes(String(l.project_id))).map((l) => String(l.id)) : [];
    if (spare.length) await setLink(spare, 'ended');
    return json({ data: { restored: true, id, name: String(p.name || ''), ...(alone ? { note: 'Its customer is gone for good, so only your studio sees it.' } : {}) } }, 200, cors);
  });
}

/** Recently deleted's projects, newest first, and what couldn't be read. A project that went with a deleted
 *  customer comes back with them, so it isn't listed again while they are listed. Once they are gone for good it
 *  stands here by itself, with no name for whoever it was for (sales item 501): what is left on file for a closed
 *  account is a label, not a person. One with no name of its own is a copy the app dropped itself. */
export async function deletedProjects(siteId: string, sinceIso: string): Promise<{ projects: { id: string; name: string; customer: string; deleted_at: unknown }[]; partial: string[] }> {
  try {
    const [gone, wentQ] = await Promise.all([
      read(`presence_projects?site_id=eq.${siteId}&deleted_at=gte.${encodeURIComponent(sinceIso)}&select=id,name,client_id,deleted_at&order=deleted_at.desc&limit=200`, 'deleted projects'),
      svc(`presence_deleted_customers?studio_site_id=eq.${siteId}&restored_at=is.null&closed_at=is.null&select=deleted_projects&order=deleted_at.desc&limit=200`).catch(() => null),
    ]);
    const went = new Set((tableMissing(wentQ) ? [] : mustRows(wentQ, 'deleted customers')).flatMap((r: any) => (Array.isArray(r.deleted_projects) ? r.deleted_projects : []).map(String)));
    const mine = gone.filter((p) => String(p.name || '').trim() && !went.has(String(p.id)));
    const ids = [...new Set(mine.map((p) => String(p.client_id || '')).filter((x) => UUID_RE.test(x)))];
    const people = ids.length ? await svc(`clients?id=in.(${ids.join(',')})&select=id,name,email,status&limit=200`).catch(() => null) : null;
    const who = new Map((people?.ok && Array.isArray(people.json) ? people.json : []).map((c: any) => [String(c.id), c.status === 'deleted' ? '' : String(c.name || c.email || '')]));
    return {
      projects: mine.map((p) => ({ id: String(p.id), name: String(p.name), customer: who.get(String(p.client_id || '')) || '', deleted_at: p.deleted_at })),
      partial: ids.length && !people?.ok ? ['names'] : [],
    };
  } catch (e) { if (!isReadFailed(e)) throw e; return { projects: [], partial: ['projects'] }; }
}
