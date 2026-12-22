// ── Builder item 534: "Client is leaving", on a site's menu in Sites ─────────────────────
//   POST   /agency/sites/:id/leaving { until: 'YYYY-MM-DD', pack?: boolean }
//          the website stays up until that day; the client is emailed that it does and that
//          their hand-over pack is ready in their portal, drawn from the live site
//          (routes/handover_pack.ts). Saying it again changes the day and keeps what the watch
//          has seen of their domain.
//   DELETE /agency/sites/:id/leaving
//          they're staying after all: the day and the watch's notes are cleared.
// The daily watch (ops/client_leaving.ts) tells the studio when the domain has moved and when
// the day comes; nothing here takes the site down. lib/client_leaving.ts holds the rules and
// the words. Before migration 0336 the columns aren't there and it says so.
import { json } from '../../_shared/http.ts';
import { appBase } from '../../_shared/app_url.ts';
import { svc } from '../lib/db.ts';
import { clientReach } from '../lib/client_reach.ts';
import type { AgencyMember } from './auth.ts';
import type { Principal } from '../../_shared/auth.ts';
import { leavingDateProblem, leavingEmail, studioToday, shortDay, type LeavingTold } from '../lib/client_leaving.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { updateReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { sendEmail } from '../commerce/account.ts';
import { loadEmailBrand } from '../lib/email_brand.ts';

const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);

export async function leavingRoute(req: Request, method: string, siteId: string, member: AgencyMember, principal: Principal, own: { id: string } | null, cors: Record<string, string>, nowIso = new Date().toISOString()): Promise<Response> {
  const at = `presence_agency_clients?site_id=eq.${siteId}&agency_id=eq.${member.agency_id}&status=eq.active`;
  const cur = await svc(`${at}&select=site_id,leaving_until,leaving_since,leaving_told&limit=1`).catch(() => null);
  if (!cur || !cur.ok) return json({ error: 'unavailable', message: 'Client is leaving needs one database step first.' }, 503, cors);
  const row = rowsOf<{ site_id: string; leaving_until?: string | null; leaving_since?: string | null; leaving_told?: (LeavingTold & { looked_at?: string | null }) | null }>(cur)[0];
  if (!row) return json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
  const site = rowsOf<{ id: string; client_id: string | null; custom_domain: string | null }>(await svc(`presence_sites?id=eq.${siteId}&select=id,client_id,custom_domain&limit=1`).catch(() => null))[0];
  if (!site) return json({ error: 'not_found', message: 'Not one of your clients.' }, 404, cors);
  const client = site.client_id ? rowsOf<{ name?: string | null; email?: string | null; contact_email?: string | null }>(await svc(`clients?id=eq.${site.client_id}&select=name,email,contact_email&limit=1`).catch(() => null))[0] : undefined;
  const name = String(client?.name || '').trim() || 'This client';

  if (method === 'DELETE') {
    const w = await svc(at, { method: 'PATCH', body: JSON.stringify({ leaving_until: null, leaving_since: null, leaving_by: null, leaving_told: null }) });
    if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
    if (own) await writeChangeEvent({ siteId: own.id, entityType: 'site', entityId: siteId, action: 'update', summary: `${name} is staying after all`, principal, provenance: 'human' }).catch(() => {});
    return json({ data: { site_id: siteId, leaving_until: null } }, 200, cors);
  }

  let b: { until?: unknown; pack?: unknown } = {};
  try { b = await req.json(); } catch { /* answered below */ }
  const until = String(b.until ?? '').trim();
  const problem = leavingDateProblem(until, await studioToday(nowIso, own?.id));   // builder 668: the studio's day
  if (problem) return json({ error: 'validation', message: problem, fields: [{ field: 'until', message: problem }] }, 422, cors);
  // a new day asks again about the day itself; what was seen of the domain stays
  const was = row.leaving_told || {};
  const told: LeavingTold = was.moved_at ? { moved_at: was.moved_at } : {};
  const w = await svc(at, { method: 'PATCH', body: JSON.stringify({ leaving_until: until, leaving_since: row.leaving_since || nowIso, leaving_by: member.email || null, leaving_told: told }) });
  if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t save. Try again.' }, 502, cors);
  if (own) await writeChangeEvent({ siteId: own.id, entityType: 'site', entityId: siteId, action: 'update', summary: `${name} is leaving: their website stays up until ${shortDay(until)}`, principal, provenance: 'human' }).catch(() => {});

  // the client's email: the day, the pack in their portal, and their domain
  let pack_sent = false, pack_to: string | null = null;
  // builder item 760: the one address rule (lib/client_reach.ts clientReach), as the kit email uses (PR 703 review N1)
  const to = String((site.client_id ? (await clientReach(site.client_id).catch(() => null))?.email : '') || client?.email || client?.contact_email || '').trim();
  if (b.pack !== false && to && own) {
    const { personToGreet } = await import('../lib/customer_names.ts');   // builder item 972: a person, never the business's first word
    const [first, brand, studioName] = await Promise.all([
      personToGreet(own.id, { clientId: String(site.client_id || ''), clientName: client?.name, customerSiteId: siteId }, (path) => svc(path).then(rowsOf)),
      loadEmailBrand(own.id).catch(() => undefined),
      svc(`presence_agencies?id=eq.${member.agency_id}&select=name&limit=1`).then((r) => String(rowsOf<{ name?: string }>(r)[0]?.name || '').trim()).catch(() => ''),
    ]);
    const m = leavingEmail({ first, studio: studioName || member.agency_name || 'Your studio', until,
      domain: site.custom_domain ? String(site.custom_domain) : null, portal: `${appBase()}/portal.html?studio=${own.id}`, accent: brand?.accent });
    pack_sent = await sendEmail(to, m.subject, m.html, brand, { critical: true, siteId: own.id }).catch(() => false);
    if (pack_sent) {
      pack_to = to;
      // the pack's own "last sent" note, as the record's Send the hand-over pack keeps it
      await updateReservedJson(siteId, RESERVED_NAMES.handoverPack, () => ({ sent_at: nowIso, sent_to: to, by: member.email || null }), member.email || 'system').catch(() => null);
    }
  }
  return json({ data: { site_id: siteId, leaving_until: until, pack_sent, pack_to, no_email: !to } }, 200, cors);
}
