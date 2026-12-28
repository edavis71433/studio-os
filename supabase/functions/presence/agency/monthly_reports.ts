// ── Every client's monthly report on one card (builder list item 160, Nov 2026) ──
//   GET /agency/monthly-reports   one row per client site: on or off, who it goes to,
//                                 what it suggests, how the last one went, why it
//                                 can't go out when it can't, and (item 200) whether
//                                 it is waiting for the website to go live
// Wix Studio sets the client report once and picks which clients get it. Ours lives in
// the studio's own Settings. Read only: each row's switch is the client's own switch
// (PUT /report/monthly, scoped to that client, which refuses a client who can't be
// emailed), so there is one setting and one set of rules, not a second copy of them.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { can, agencySiteIds, studioOwnSiteIds } from './auth.ts';
import type { AgencyMember } from './auth.ts';
import { RESERVED_NAMES } from '../lib/reserved_store.ts';
import { elsewhereHost, recordedHostsFor } from '../lib/portal_address.ts';
import { normalizeReportSetting, blockedReason, reportResult, reportSiteLive } from '../ops/monthly_report.ts';

const rows = (r: unknown): any[] => { const j = (r as { json?: unknown } | null)?.json; return Array.isArray(j) ? j : []; };
const safe = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
// the first word of the person's name, for "Sam + 1 more", when it reads as a name
const firstWord = (name: unknown) => { const w = String(name || '').trim().split(/\s+/)[0] || ''; return /^[\p{L}][\p{L}'’.-]{0,30}$/u.test(w) ? w : ''; };

export interface ReportRow {
  site_id: string; name: string; who: string; email: string | null; enabled: boolean; blocked: string | null;
  more: number; copy: boolean; propose: 'off' | 'auto' | 'own'; last: { month: string; status: string; reason: string | null } | null;
  live: boolean;   // item 200: false while the report waits for the website to go live
}

/** The rows, by name. Pure: the reads put together. */
export function reportRows(i: {
  ids: string[];
  sites: Array<{ id: string; client_id?: string | null; status?: string | null; last_published_at?: string | null; edition?: string | null; no_website?: boolean }>;
  names: Array<{ site_id: string; business_name?: string | null }>;
  display?: Record<string, string>;   // sales item 285: each customer site's one name, as Home and Customers show it
  clients: Array<{ id: string; email?: string | null; name?: string | null }>;
  settings: Array<{ site_id: string; body: string }>;
  suppressed: Record<string, string>;   // email (lower case) → opt_out | bounce | complaint
}): ReportRow[] {
  const out: ReportRow[] = [];
  for (const id of i.ids) {
    const site = i.sites.find((s) => s.id === id);
    if (!site) continue;
    const client = i.clients.find((c) => c.id === site.client_id) || null;
    let body: unknown = null; try { body = JSON.parse(i.settings.find((s) => s.site_id === id)?.body || 'null'); } catch { /* an unreadable row reads as off */ }
    const s = normalizeReportSetting(body);
    const last = reportResult(s, new Date().toISOString());   // builder item 701: a month that was cut off is said
    const email = client?.email ? String(client.email).trim() : null;
    const name = String(i.display?.[id] || i.names.find((n) => n.site_id === id)?.business_name || client?.name || '').trim() || 'Unnamed client';
    out.push({
      site_id: id, name, who: firstWord(client?.name), email, enabled: s.enabled,
      blocked: site.no_website ? 'no_website' : blockedReason(email, email ? i.suppressed[email.toLowerCase()] || null : null),
      more: s.cc.length, copy: !!s.copy_to, propose: s.propose.mode,
      last: last ? { month: last.month, status: last.status, reason: last.reason } : null,
      live: reportSiteLive(site),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** GET /agency/monthly-reports, or null when the route is someone else's. */
export async function handleMonthlyReports(route: string, method: string, member: AgencyMember, cors: Record<string, string>): Promise<Response | null> {
  if (route !== '/agency/monthly-reports' || method !== 'GET') return null;
  if (!can(member.role, 'read')) return json({ error: 'forbidden', message: 'Your role doesn’t include this.' }, 403, cors);
  const [ids, own] = await Promise.all([agencySiteIds(member.agency_id), studioOwnSiteIds(member.agency_id)]);
  if (!ids.length) return json({ data: { rows: [], can_change: can(member.role, 'manage_clients') } }, 200, cors);
  const list = `(${ids.join(',')})`;
  const [sitesQ, namesQ, setQ] = await Promise.all([
    svc(`presence_sites?id=in.${list}&select=id,client_id,status,last_published_at,edition,custom_domain&limit=1000`),
    safe(svc(`presence_identity?site_id=in.${list}&select=site_id,business_name&limit=1000`)),
    svc(`presence_sales_templates?site_id=in.${list}&kind=eq.proposal&name=eq.${encodeURIComponent(RESERVED_NAMES.monthlyReport)}&deleted_at=is.null&select=site_id,body&order=updated_at.desc&limit=1000`),
  ]);
  // a failed read of the sites or the settings is not "every report off": the card says it couldn't load
  if (!(sitesQ as { ok?: boolean }).ok || !(setQ as { ok?: boolean }).ok) return json({ error: 'read_failed', message: 'The monthly reports couldn’t load just now.' }, 502, cors);
  const sites = rows(sitesQ);
  // builder item 943: a customer with no website address anywhere has nothing to report on. Addresses that couldn't be read aren't "none": the switch asks again
  const kept = await recordedHostsFor(sites.filter((s) => s.edition === 'monitor').map((s) => String(s.id)));
  for (const s of sites) s.no_website = !!kept && s.edition === 'monitor' && !elsewhereHost(s, { domain: kept.get(String(s.id)) });
  const clientIds = [...new Set(sites.map((s) => String(s.client_id || '')).filter(Boolean))];
  const clientsQ = clientIds.length ? await safe(svc(`clients?id=in.(${clientIds.join(',')})&select=id,email,name&limit=1000`)) : { ok: true, json: [] };
  if (!(clientsQ as { ok?: boolean })?.ok) return json({ error: 'read_failed', message: 'The monthly reports couldn’t load just now.' }, 502, cors);   // sales item 474: it said “no email on their record” about everyone
  const clients = rows(clientsQ);
  const { suppressionOf, scopeOf } = await import('../routes/email_infra.ts');
  const { studioSiteFor } = await import('../lib/client_reach.ts');
  const suppressed: Record<string, string> = {};
  // builder item 532: each report goes out in its studio's name, so each is checked against that studio's own list
  await Promise.all(sites.map(async (st) => {
    const c = clients.find((x) => String(x.id) === String(st.client_id || ''));
    const e = String(c?.email || '').trim().toLowerCase(); if (!e) return;
    const scope = scopeOf((await studioSiteFor(String(st.id)).catch(() => null)) || st.id);
    const r = await suppressionOf(e, scope).catch(() => null); if (r) suppressed[e] = String(r);
  }));
  // the newest row per site wins (reserved_store reads it the same way)
  const settings: Array<{ site_id: string; body: string }> = [];
  for (const r of rows(setQ)) if (!settings.some((s) => s.site_id === r.site_id)) settings.push({ site_id: String(r.site_id), body: String(r.body || '') });
  // sales item 285: the same name for each customer as Home and Customers (lib/customer_names.ts)
  const { customerNamesBySite } = await import('../lib/customer_names.ts');
  const display = await customerNamesBySite(ids).catch(() => ({} as Record<string, string>));
  return json({ data: { rows: reportRows({ ids, sites, names: rows(namesQ), display, clients, settings, suppressed }).filter((r) => r.enabled || !own.has(String(r.site_id))),   // builder item 629: the studio's own site gets no client report (one already on stays, to be turned off)
      can_change: can(member.role, 'manage_clients') } }, 200, cors);
}
