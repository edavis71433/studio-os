// ── Presence Platform Services routes (M14) ─────────────────────────────────
//   GET  /export                    — everything the customer owns, portable (the right to leave)
//   GET  /launch                    — the Launch Assistant checklist, from actual state
// Plus new prepare goals handled in foundations.ts: transfer_in, transfer_out,
// email_setup, dns_repair. Nothing here changes the world: documents, plans,
// and reads only — the approval law owns every real change.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { readZone, bareDomain } from '../platform/dns.ts';
import { emailFacts } from '../platform/email_providers.ts';
import { buildExport } from '../platform/exporter.ts';
import { buildLaunchChecklist } from '../platform/launch.ts';
import type { SiteRow } from '../lib/site.ts';
import { siteState, publishedOnce, type SiteExtra } from '../lib/site_live.ts';
import type { Principal } from '../../_shared/auth.ts';
import { guardedFetch } from '../../_shared/tools/url_guard.ts';   // builder item 204

const fence = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };

/** Builder item 680: published and reachable by the one live rule, or not answering (still
 *  published); a site taken offline or paused is not. If its offline facts can't be read the
 *  checklist says what it said before, published once. */
function publishedNow(site: SiteRow, liveQ: { ok: boolean; json: unknown } | null): boolean {
  const row = liveQ?.ok && Array.isArray(liveQ.json) ? (liveQ.json[0] as SiteExtra | undefined) : undefined;
  if (!row) return publishedOnce(site);
  const k = siteState(site, { ...row, id: site.id }).key;
  return k === 'live' || k === 'down';
}

async function siteDomain(site: SiteRow): Promise<string | null> {
  if (site.custom_domain) return site.custom_domain;
  const c = await svc(`presence_monitor_connections?site_id=eq.${site.id}&status=eq.verified&select=domain&limit=1`);
  return c.json?.[0]?.domain ?? null;
}

export async function handleExport(site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // builder item 863: the account's owner, not a studio inside it or a seat
  const own = !principal.scope && principal.kind === 'client' && (!principal.member || principal.member.role === 'business_owner');
  // review of 863 (5): what its clients wrote goes only to those Download my data lets in
  const { mayExportAll } = await import('./sales_export.ts');
  const data = await buildExport(site, own, (await mayExportAll(site, principal)) === 'yes');
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: 'Exported everything (ownership export)', principal, provenance: 'human', fields: ['export'] });
  return json({ data }, 200, cors);
}

/** Builder item 700 (review L11 #1): is anything counting this site's visitors? Every site the
 *  studio hosts counts its own (the Analytics page shows them); a site hosted elsewhere needs
 *  Google Analytics connected. The launch list used to read an evidence line that was said
 *  for every site, so "Analytics connected" was never done and the list stopped at 8 of 9. Pure. */
export function analyticsOn(i: { edition?: string | null; gaConnected: boolean | null; hasEvidence: boolean; evTypes: Set<string> }): boolean {
  if (i.edition !== 'monitor') return true;
  if (i.gaConnected !== null) return i.gaConnected;
  return i.hasEvidence && !i.evTypes.has('analytics.not_connected');   // the read failed: the last evidence run's word
}

/** The Launch Assistant checklist for a site, from ACTUAL state (live probes +
 *  evidence + zone). Extracted so the CMS-UX-4 Website Health page can project
 *  the very same honest done/todo/n-a signals — one gather, one source. */
export async function siteLaunchChecklist(site: SiteRow) {
  const now = new Date().toISOString();
  const domain = await siteDomain(site);
  // builder item 680 (review L15 19h): "Website published" follows the one live rule
  // (lib/site_live.ts), so a site taken offline doesn't tick it; that needs the offline facts
  const [zone, conn, runQ, reviewQ, liveQ, gaQ] = await Promise.all([
    domain ? fence(readZone(bareDomain(domain), now)) : Promise.resolve(null),   // the bare name: email never lives on "www."
    svc(`presence_monitor_connections?site_id=eq.${site.id}&select=status&limit=1`),
    svc(`presence_evidence_runs?site_id=eq.${site.id}&finished_at=not.is.null&error_text=is.null&select=id&order=started_at.desc&limit=1`),
    svc(`presence_ai_reviews?site_id=eq.${site.id}&select=id&limit=1`),
    fence(svc(`presence_sites?id=eq.${site.id}&select=offline_at,uptime_fail_streak&limit=1`)),
    // builder item 700: a site hosted elsewhere counts visits only through Google Analytics
    site.edition === 'monitor' ? fence(svc(`presence_connections?site_id=eq.${site.id}&provider_key=eq.google_analytics&status=eq.connected&select=site_id&limit=1`)) : Promise.resolve(null),
  ]);
  let evTypes = new Set<string>(); let a11yCrit = 0; let hasEvidence = false;
  if (runQ.json?.[0]?.id) {
    const evQ = await svc(`presence_evidence?run_id=eq.${runQ.json[0].id}&select=type,severity,category&limit=1000`);
    hasEvidence = true;
    for (const e of (evQ.json ?? []) as Array<{ type: string; severity: string; category: string }>) {
      evTypes.add(e.type);
      if (e.category === 'accessibility' && e.severity === 'critical') a11yCrit++;
    }
  }
  const liveUrl = domain ? `https://${domain}` : null;
  const [httpsOk, sitemapOk] = await Promise.all([
    // builder item 204: the domain is typed, so both checks go through the guarded fetcher
    liveUrl ? fence((async () => (await guardedFetch(liveUrl, { method: 'HEAD', signal: AbortSignal.timeout(6000) })).ok)()) : Promise.resolve(null),
    liveUrl ? fence((async () => (await guardedFetch(liveUrl + '/sitemap.xml', { method: 'HEAD', signal: AbortSignal.timeout(6000) })).ok)()) : Promise.resolve(null),
  ]);
  const rec = zone?.records ?? [];
  const mail = emailFacts(rec, domain ? bareDomain(domain) : '');
  return buildLaunchChecklist({
    edition: site.edition, domain,
    apex_resolves: zone ? rec.some((r) => (r.type === 'A' || r.type === 'AAAA' || r.type === 'CNAME') && r.name === domain) : null,
    https_ok: httpsOk,
    published: publishedNow(site, liveQ),
    monitor_verified: conn.json?.[0]?.status === 'verified',
    sitemap_present: sitemapOk,
    gbp_connected: hasEvidence && !evTypes.has('local_presence.profile_unconnected'),
    analytics_connected: analyticsOn({ edition: site.edition, gaConnected: gaQ && gaQ.ok && Array.isArray(gaQ.json) ? gaQ.json.length > 0 : null, hasEvidence, evTypes }),
    email_has_mx: mail.hasMail,
    email_authenticated: mail.hasSpf && mail.hasDmarc,
    accessibility_criticals: a11yCrit,
    review_done: (reviewQ.json ?? []).length > 0,
  });
}

export async function handleLaunch(site: SiteRow, cors: Record<string, string>) {
  return json({ data: await siteLaunchChecklist(site) }, 200, cors);
}
