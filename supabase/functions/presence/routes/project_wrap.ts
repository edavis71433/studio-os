// ── Wrap up, when a project's last step is done (builder item 810, Dec 19 2026) ──────────────
// The record's Wrap up card: whether the client has a monthly plan running (so "Set up monthly care" is
// offered only to one with none), and "Ask for a review" sent on its press. Its own file so it loads
// when first needed, not at every wake of the function (tests/presence/cold_start_size_505_test.mjs).
import { dealsOfCustomer } from '../lib/customer_invoices.ts';
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { UUID_RE } from '../lib/uuid.ts';
import { isStudioSide, studioDenied, loadProject, projectEvent } from './projects.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const rows = (r: { json?: unknown }) => (Array.isArray((r as any).json) ? (r as any).json : []) as any[];

/** The Wrap up card's facts, read only when every step is done: whether the client has a monthly plan running,
 *  and when the review was last asked (by its kind, so fifty later events never hide it). A read that fails
 *  gives null for that fact: nothing is offered on a guess. */
export async function wrapFacts(siteId: string, project: { id: string; client_id?: unknown }): Promise<{ care: { has_plan: boolean } | null; review_asked_at: string | null }> {
  const cid = String(project.client_id || '');
  const [care, ev] = await Promise.all([
    UUID_RE.test(cid) ? carePlanOf(siteId, cid) : Promise.resolve(null),
    svc(`presence_project_events?project_id=eq.${project.id}&site_id=eq.${siteId}&kind=eq.review_asked&select=created_at&order=created_at.desc&limit=1`).catch(() => null),
  ]);
  const at = ev && ev.ok ? rows(ev)[0]?.created_at : null;
  return { care, review_asked_at: at ? String(at) : null };
}

/** Builder item 810: whether this customer has a monthly plan running with the studio: a retainer on any of
 *  their deals (active, past due or in a trial), or an active recurring invoice: the rule the client's own
 *  page uses for its next step (lib/next_step.ts, "Set up their monthly care"). null when a read fails. */
export async function carePlanOf(siteId: string, clientId: string): Promise<{ has_plan: boolean } | null> {
  const deals = await dealsOfCustomer(clientId, { siteId, select: 'retainer' });
  if (!deals) return null;
  if (deals.some((d) => ['active', 'past_due', 'trialing'].includes(String(d?.retainer?.status || '')))) return { has_plan: true };
  const ids = deals.map((d) => String(d.id || '')).filter((x) => UUID_RE.test(x));
  if (!ids.length) return { has_plan: false };
  const rq = await svc(`presence_recurring_invoices?site_id=eq.${siteId}&deal_id=in.(${ids.join(',')})&status=eq.active&deleted_at=is.null&select=id&limit=1`);
  if (!rq.ok || !Array.isArray(rq.json)) return null;
  return { has_plan: rows(rq).length > 0 };
}

/** POST /projects/:id/wrap/review — the Wrap up card's "Ask for a review", sent on its press. It is
 *  the one review ask (routes/reviews.ts: the same email as Settings' automatic ask after a project is
 *  done), to this project's client, pointing at the studio's Google review box when it has one, else
 *  its own review page. The ask's own rules answer as they do there: once a month a person, and an
 *  address that opted out gets nothing. The record keeps when it went (an internal event, never shown
 *  to the client) so the card can say "Asked Dec 20". Studio side only. */
export async function handleProjectWrapReview(req: Request, jwt: string, site: SiteRow, principal: Principal, id: string, cors: Record<string, string>): Promise<Response> {
  if (!UUID_RE.test(id)) return json({ error: 'bad_request' }, 400, cors);
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, cors);
  const project = await loadProject(site.id, id);
  if (!project) return json({ error: 'not_found', message: 'That project isn’t here.' }, 404, cors);
  if (!(await isStudioSide(jwt, site, principal))) return studioDenied(cors);
  const cid = String(project.client_id || '');
  if (!UUID_RE.test(cid)) return json({ error: 'no_client', message: 'This project has no client to ask.' }, 422, cors);
  if (!project.client_visible) return json({ error: 'hidden', message: 'This project is hidden from them, so no email about it goes to them. Show it to them first.' }, 409, cors);   // builder 954
  // the client is reached through this studio's own link to this project, as every email to them is (service_bridge.ts)
  const lq = await svc(`presence_service_links?project_id=eq.${id}&agency_site_id=eq.${site.id}&customer_client_id=eq.${cid}&status=eq.active&select=customer_site_id&limit=1`);
  if (!lq.ok || !Array.isArray(lq.json)) return json({ error: 'read_failed', message: 'Their details couldn’t be read just now, so nothing was sent. Try again.' }, 502, cors);
  const link = rows(lq)[0];
  if (!link) return json({ error: 'no_client', message: 'This project isn’t linked to their portal, so there’s nobody to ask from here.' }, 422, cors);
  const cq = await svc(`clients?id=eq.${cid}&select=name,email,contact_email&limit=1`);
  if (!cq.ok || !Array.isArray(cq.json)) return json({ error: 'read_failed', message: 'Their details couldn’t be read just now, so nothing was sent. Try again.' }, 502, cors);
  const client = rows(cq)[0];
  const email = String(client?.email || client?.contact_email || '').trim().toLowerCase();
  if (!client || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'no_email', message: 'There’s no email on their customer page to send it to. Add one there first.' }, 422, cors);
  // greet the person when the record knows one ("Hi Ivy,"), never the business ("Hi Harbor Bakery,")
  let name = '';
  try {
    const { loadCustomerNames, greetingName } = await import('../lib/customer_names.ts');
    const names = await loadCustomerNames(site.id, [{ clientId: cid, clientName: client.name, customerSiteId: link?.customer_site_id || null }], async (path) => rows(await svc(path)));
    name = greetingName(names[cid]);
  } catch { name = ''; }
  const { handleReviewRequest } = await import('./reviews.ts');
  // builder 835: the card promises "One email asking how it went", so it carries the signed survey link too
  const survey = await (await import('../lib/survey_link.ts')).surveyLinkUrl(cid).catch(() => '');
  const ask = (destination: 'google' | 'site') => handleReviewRequest(new Request(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, name, destination }) }), site, principal, cors, survey ? { survey } : {});
  let r = await ask('google');
  if (r.status === 409) r = await ask('site');   // no Google review box yet: the studio's own review page
  const body = await r.json().catch(() => null) as { data?: { sent?: boolean; destination?: string } } | null;
  // builder item 883: the database refused this line until 0685, and nobody heard. The email has gone either way, so the
  // page says when it won't be remembered
  if (r.ok && body?.data?.sent === true) {
    const noted = await projectEvent(site.id, id, 'review_asked', principal, false, { to: email, destination: body.data.destination || '' });
    if (!noted) (body.data as Record<string, unknown>).noted = false;
  }
  return json(body ?? { error: 'failed', message: 'That didn’t go out. Try again.' }, r.status, cors);
}
