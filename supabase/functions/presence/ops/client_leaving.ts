// ── Builder item 534: the daily watch over clients who are leaving ───────────────────────
// Once a day for each client the studio marked "Client is leaving" (lib/client_leaving.ts):
// where does their domain point (lib/hosting_guard.ts), and is their last day here? The studio
// hears once when the domain has moved to its new host, and once when the last day comes:
// "nothing points here now, move it to the Trash" or "their domain still points here, so it
// stays up". Nothing is taken down or deleted here: the studio decides, and the hosting is never
// removed while the domain points at it. Before migration 0336 there are no leaving clients and
// this does nothing.
import { svc } from '../lib/db.ts';
import { domainStillPointsHere } from '../lib/hosting_guard.ts';
import { leavingStep, leavingStudioEmail, studioToday, type LeavingTold } from '../lib/client_leaving.ts';
import { studioSiteFor } from '../lib/client_reach.ts';
import { emailOperator } from '../lib/service_bridge.ts';

/** Each leaving client is looked at no more often than this. */
export const LEAVING_LOOK_EVERY_MS = 20 * 3600_000;
const rowsOf = <T,>(r: { ok?: boolean; json?: unknown } | null): T[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as T[] : []);

export async function runLeavingWatch(nowIso = new Date().toISOString(), limit = 50): Promise<{ leaving?: number; looked?: number; told?: number; skipped_unmigrated?: true; failures?: number }> {
  const q = await svc(`presence_agency_clients?status=eq.active&leaving_until=not.is.null&select=site_id,agency_id,leaving_until,leaving_told&order=leaving_until.asc&limit=${Math.max(1, Math.min(200, limit))}`).catch(() => null);
  if (!q || !q.ok) return { skipped_unmigrated: true };   // before migration 0336
  const rows = rowsOf<{ site_id: string; agency_id: string; leaving_until: string; leaving_told?: (LeavingTold & { looked_at?: string | null }) | null }>(q);
  const now = Date.parse(nowIso);
  // builder 668: each studio's own day, read once per studio
  const days = new Map<string, string>();
  const dayFor = async (studio: string | null) => { const k = studio || ''; if (!days.has(k)) days.set(k, await studioToday(nowIso, studio)); return days.get(k)!; };
  let looked = 0, told = 0, failures = 0;
  for (const r of rows) {
    try {
      const was = r.leaving_told || {};
      const last = Date.parse(String(was.looked_at || ''));
      if (Number.isFinite(last) && now - last < LEAVING_LOOK_EVERY_MS) continue;
      const site = rowsOf<{ id: string; client_id: string | null; custom_domain: string | null; netlify_site_id: string | null; domain_serving?: string | null; domain_registered_name?: string | null }>(
        await svc(`presence_sites?id=eq.${r.site_id}&select=id,client_id,custom_domain,netlify_site_id,domain_serving,domain_registered_name&limit=1`).catch(() => null))[0];
      if (!site) continue;
      looked++;
      const hasDomain = !!String(site.custom_domain || '').trim();
      const hold = hasDomain ? await domainStillPointsHere(site) : { held: false };
      const until = String(r.leaving_until).slice(0, 10);
      const studio = await studioSiteFor(site.id).catch(() => null);
      const step = leavingStep({ until, today: await dayFor(studio), held: hold.held, hasDomain, told: was });
      const next: LeavingTold & { looked_at: string } = { ...was, looked_at: nowIso };
      if (step) {
        const client = rowsOf<{ name?: string | null }>(site.client_id ? await svc(`clients?id=eq.${site.client_id}&select=name&limit=1`).catch(() => null) : null)[0];
        const m = leavingStudioEmail(step, { client: String(client?.name || '').trim() || 'A client', until, domain: hasDomain ? String(site.custom_domain) : null });
        const sent = studio ? await emailOperator(studio, m.subject, m.html, 'client-leaving').catch(() => false) : false;
        // said once: marked whether or not the email went (the card on Sites says the same)
        next[step === 'moved' ? 'moved_at' : step === 'due' ? 'due_at' : 'held_at'] = nowIso;
        if (sent) told++;
      }
      await svc(`presence_agency_clients?site_id=eq.${r.site_id}&agency_id=eq.${r.agency_id}&status=eq.active`, { method: 'PATCH', body: JSON.stringify({ leaving_told: next }) });
    } catch { failures++; }
  }
  return { leaving: rows.length, looked, told, ...(failures ? { failures } : {}) };
}
