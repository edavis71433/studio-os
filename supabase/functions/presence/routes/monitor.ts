// ── Presence Monitor connection routes (M11) ────────────────────────────────
//   GET    /monitor/connection   — the connection (url, method, token, status)
//   POST   /monitor/connect      — {url, method?} → pending connection + instructions
//   POST   /monitor/verify       — run the read-only ownership check
//   DELETE /monitor/connection   — disconnect (observation stops)
// Observation only, forever: this file and everything it calls performs GET
// fetches and DNS lookups. Nothing on the customer's website, DNS, hosting,
// or infrastructure is ever modified. Monitor sites only.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import { writeChangeEvent } from '../lib/provenance.ts';
import { readRecordedAddress } from '../lib/portal_address.ts';
import { changeActorKind } from '../lib/actor_kind.ts';
import { studioSiteFor } from '../lib/client_reach.ts';
import { raiseNotice } from '../lib/notice.ts';
import { verifyConnection, fetchExternalSite } from '../monitor/external.ts';
import { assertPublicHttpUrl } from '../../_shared/tools/url_guard.ts';
import { assessMigrationReadiness } from '../monitor/readiness.ts';
import type { ReadinessReport } from '../monitor/readiness.ts';
import type { SiteRow } from '../lib/site.ts';
import type { Principal } from '../../_shared/auth.ts';

const CONN_SELECT = 'site_id,url,domain,platform,method,token,status,verified_at,last_checked_at,last_check_note,created_at';
const METHODS = ['dns', 'meta', 'file'];

const instructions = (method: string, token: string, domain: string) =>
  method === 'dns' ? `Add a DNS TXT record on _dds-verify.${domain} with this value: ${token}`
  : method === 'file' ? `Place a file at /dds-verify-${token}.txt on your website containing exactly: ${token}`
  : `Add this tag inside your homepage's <head>: <meta name="dds-site-verification" content="${token}">`;

export async function handleMonitorGet(_jwt: string, site: SiteRow, cors: Record<string, string>) {
  // Service-role read, deliberately. `site` only reaches this handler after
  // index.ts authorized the caller for it (owner via resolveSite/RLS, agency
  // operator via resolveScopedSite — fail-closed — and client_reviewers are
  // refused at the reviewer boundary). The previous asUser read answered NULL
  // for a scoped operator (RLS: my_presence_site_ids covers only the caller's
  // OWN clients), so the card showed "Connect" over an existing connection —
  // and one more tap would merge-duplicate a fresh token over a VERIFIED row.
  const r = await svc(`presence_monitor_connections?site_id=eq.${site.id}&select=${CONN_SELECT}&limit=1`);
  if (!r.ok) return json({ error: 'read_failed', message: 'We couldn’t check the connection just now.' }, 502, cors);
  const c = r.json?.[0] ?? null;
  return json({ data: c ? { ...c, instructions: instructions(c.method, c.token, c.domain) } : null }, 200, cors);
}

export async function handleMonitorConnect(req: Request, site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // Who may record an external website address here:
  //   edition 'monitor'                 — always (this workspace exists to observe one).
  //   edition 'presence', UNPUBLISHED   — yes: a rebuild-in-progress whose client is
  //     already live at their own domain. Recording it feeds Search Console now
  //     (gscDomainFor prefers a recorded external domain over the unpublished
  //     hosting subdomain) WITHOUT flipping the edition — a bare edition flip is
  //     unsafe (provisionForSignup re-syncs edition from the entitlement plan, and
  //     'monitor' would revoke drafting/publishing at the index.ts boundary).
  //   edition 'presence', PUBLISHED     — refused: the website we host IS their
  //     website; its own domain is the Search Console property.
  if (site.edition !== 'monitor' && site.last_published_at) {
    return json({ error: 'not_monitor', message: 'This website is hosted and published here — its own address is what Google reports on. There’s nothing elsewhere to record.' }, 400, cors);
  }
  let body: { url?: string; method?: string } = {};
  try { body = await req.json(); } catch { return json({ error: 'bad_json', message: 'That didn’t read right.' }, 400, cors); }
  let url: URL;
  try {
    url = new URL(String(body?.url || ''));
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) throw new Error('bad');
  } catch { return json({ error: 'bad_url', message: 'A full website address is needed — like https://yourbusiness.com.' }, 400, cors); }
  const method = METHODS.includes(String(body?.method)) ? String(body?.method) : 'meta';
  const clean = `${url.protocol}//${url.host}/`;
  // Item 71: only a public website is ever fetched (a private or internal address is refused)
  try { await assertPublicHttpUrl(clean); }
  catch { return json({ error: 'bad_url', message: 'That address isn’t a public website. Use the one people type to reach it, like https://yourbusiness.com.' }, 400, cors); }

  // read-only look at the homepage: platform detection is a courtesy, not a gate
  let platform = 'custom';
  try { const ext = await fetchExternalSite(clean, { homeOnly: true }); if (ext) platform = ext.platform; } catch { /* detection optional */ }

  // builder item 747 (review Dec 13, L13 #9): Connect pressed again on the website already verified
  // wrote a new proof code over it and set it back to pending; the same address stays as it is. A
  // read that fails stops here, rather than writing over what may be a verified connection.
  const had = await svc(`presence_monitor_connections?site_id=eq.${site.id}&select=${CONN_SELECT}&limit=1`).catch(() => null);
  if (!had || !had.ok) return json({ error: 'read_failed', message: 'We couldn’t check the connection just now. Try again in a minute.' }, 502, cors);
  const cur = Array.isArray(had.json) ? had.json[0] : null;
  if (cur && cur.status === 'verified' && String(cur.url || '') === clean) return json({ data: { ...cur, instructions: instructions(cur.method, cur.token, cur.domain) } }, 200, cors);
  // builder item 945: another address takes the one on its card on Sites along, and what was known about the old name goes
  if (!(await (await import('../lib/watched_address.ts')).addressFollows(site, cur, url.hostname))) return json({ error: 'write_failed', message: 'That didn’t save. Please try again.' }, 502, cors);
  const token = 'dds-' + crypto.randomUUID().replace(/-/g, '').slice(0, 24);
  const w = await svc(`presence_monitor_connections?on_conflict=site_id&select=${CONN_SELECT}`, {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ site_id: site.id, url: clean, domain: url.hostname, platform, method, token, status: 'pending', verified_at: null, last_check_note: '' }),
  });
  if (!w.ok || !w.json?.[0]) return json({ error: 'write_failed', message: 'That didn’t save — please try again.' }, 502, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Connected website ${url.hostname} (pending verification)`, principal, provenance: 'human', fields: ['monitor_connection'] });
  const c = w.json[0];
  return json({ data: { ...c, instructions: instructions(c.method, c.token, c.domain) } }, 200, cors);
}

export async function handleMonitorVerify(site: SiteRow, principal: Principal, cors: Record<string, string>) {
  const q = await svc(`presence_monitor_connections?site_id=eq.${site.id}&select=${CONN_SELECT}&limit=1`);
  const c = q.json?.[0];
  if (!c) return json({ error: 'not_connected', message: 'Connect your website first.' }, 404, cors);
  const result = await verifyConnection(c);
  const patch: Record<string, unknown> = { last_checked_at: new Date().toISOString(), last_check_note: result.note };
  if (result.verified && c.status !== 'verified') { patch.status = 'verified'; patch.verified_at = new Date().toISOString(); }
  await svc(`presence_monitor_connections?site_id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify(patch) });
  if (result.verified && c.status !== 'verified') {
    await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'update', summary: `Website ownership verified (${c.domain})`, principal, provenance: 'human', fields: ['monitor_connection'] });
  }
  return json({ data: { verified: result.verified, note: result.note } }, 200, cors);
}

/** Compute + quietly store the Migration Readiness assessment. Shared by the
 *  admin route (full detail) and the studio's bulk readiness action. Read-only
 *  toward the customer's website; deterministic given pages + evidence. */
export async function computeReadiness(site: SiteRow): Promise<ReadinessReport | null> {
  const connQ = await svc(`presence_monitor_connections?site_id=eq.${site.id}&status=eq.verified&select=url&limit=1`);
  const conn = connQ.json?.[0];
  if (!conn?.url) return null;
  const ext = await (async () => { try { return await fetchExternalSite(conn.url); } catch { return null; } })();
  if (!ext || !ext.pages.length) return null;
  const runQ = await svc(`presence_evidence_runs?site_id=eq.${site.id}&finished_at=not.is.null&error_text=is.null&select=id&order=started_at.desc&limit=1`);
  let evidence: Array<{ category: string; type: string; severity: string; human: string }> = [];
  if (runQ.json?.[0]?.id) {
    const evQ = await svc(`presence_evidence?run_id=eq.${runQ.json[0].id}&select=category,type,severity,human&limit=1000`);
    evidence = evQ.json ?? [];
  }
  const report = assessMigrationReadiness(ext.pages, evidence);
  await svc(`presence_monitor_connections?site_id=eq.${site.id}`, {
    method: 'PATCH', body: JSON.stringify({ readiness: report, readiness_at: new Date().toISOString() }),
  });
  return report;
}

export async function handleMonitorDisconnect(site: SiteRow, principal: Principal, cors: Record<string, string>) {
  // builder item 945: one address, so it goes from its card on Sites too, as Remove the address there takes it off here
  const kept = site.edition === 'monitor' ? await readRecordedAddress(site.id) : null;
  if (kept === 'failed' || (kept && !(await (await import('../lib/watched_address.ts')).addressFollows(site, kept, '')))) return json({ error: 'write_failed', message: 'That didn’t save. Press Disconnect again in a moment.' }, 502, cors);
  const w = await svc(`presence_monitor_connections?site_id=eq.${site.id}&select=domain`, {
    method: 'DELETE', headers: { Prefer: 'return=representation' },
  });
  if (!w.ok) return json({ error: 'write_failed', message: 'That didn’t save. Press Disconnect again in a moment.' }, 502, cors);
  if (!w.json?.[0]) return json({ error: 'not_found', message: 'No website is connected.' }, 404, cors);
  await writeChangeEvent({ siteId: site.id, entityType: 'settings', entityId: null, action: 'delete', summary: `Disconnected website ${w.json[0].domain}`, principal, provenance: 'human' });
  // builder item 945: with the address go the checks and the reminders, so when it is the client who takes it off, their studio has a line in its bell. Nobody is emailed
  if (site.edition === 'monitor' && changeActorKind(principal) === 'client' && await studioSiteFor(site.id).catch(() => null)) {
    await raiseNotice({ siteId: site.id, clientId: site.client_id, kind: 'domain_expiry', period: `gone:${new Date().toISOString()}`, push: false,
      headline: `${w.json[0].domain} was disconnected by ${principal.email || 'the client'}`, body: 'The check every 15 minutes and any reminders before its domain runs out ended with it.' });
  }
  return json({ data: { ok: true } }, 200, cors);
}
