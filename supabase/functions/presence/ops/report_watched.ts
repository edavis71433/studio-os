// ── What was watched in a month, read for the monthly report (builder item 943) ───────────────
// For a website on its own host: where it is, and what the 15-minute checks and the daily domain round
// know about it. The words are in lib/report_watched.ts. Loads with the report, never when the server wakes.
import { svc } from '../lib/db.ts';
import { elsewhereHost, freeAddressFrom, readRecordedAddress, type RecordedAddress } from '../lib/portal_address.ts';
import { studioSiteFor } from '../lib/client_reach.ts';
import { studioZone } from '../lib/studio_clock.ts';
import { dayIn } from '../lib/day_in.ts';
import { foldChecks, type WatchedMonth } from '../lib/report_watched.ts';
import type { SiteRow } from '../lib/site.ts';

type Kept = (RecordedAddress & { status?: string | null; verified_at?: string | null }) | null;
/** Where the website is, with its record: `host` is '' when nobody gave an address and null when that couldn't be read;
 *  `proven` when its owner proved it is theirs, so the daily checks read that website and not the empty draft kept here. */
export async function whereWatched(site: Pick<SiteRow, 'id' | 'edition' | 'custom_domain'>): Promise<{ host: string | null; kept: Kept; proven: boolean }> {
  const r = await readRecordedAddress(site.id), kept = (r === 'failed' ? null : r) as Kept;
  return { host: elsewhereHost(site, kept) || (r === 'failed' ? null : ''), kept, proven: kept?.status === 'verified' };
}

/** Its checks go over https, so an answer means its padlock works; one proved at a plain address is checked there. Pure. */
export const checkedSecurely = (at: { kept: Kept; proven: boolean }) => !(at.proven && /^http:/i.test(String(at.kept?.url || '')));

/** What was watched in a month ("2026-11"). `historic`: a month drawn long after it ended. */
export async function watchedMonth(site: SiteRow, at: { host: string | null; kept: Kept; proven: boolean }, month: string, historic = false): Promise<WatchedMonth> {
  const [y, m] = month.split('-').map(Number), next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  const [days, row, zone] = await Promise.all([
    svc(`presence_uptime_days?site_id=eq.${site.id}&day=gte.${month}-01&day=lt.${next}-01&select=day,checks,ok_checks&limit=40`).catch(() => null),
    historic ? null : svc(`presence_sites?id=eq.${site.id}&select=domain_expires_at,domain_registrar,domain_registered_name&limit=1`).catch(() => null),
    historic ? '' : studioSiteFor(site.id).then((s) => (s ? studioZone(s) : '')).catch(() => ''),
  ]);
  const d = row && row.ok && Array.isArray(row.json) ? row.json[0] as { domain_expires_at?: string | null; domain_registrar?: string | null; domain_registered_name?: string | null } | undefined : undefined;
  const host = at.host || '';
  return {
    host, secure: checkedSecurely(at),
    checks: days && days.ok && Array.isArray(days.json) ? foldChecks(days.json, month) : null,
    ...(historic || freeAddressFrom(host) ? {} : { renews: d?.domain_expires_at ? { on: dayIn(d.domain_expires_at, zone), past: Date.parse(d.domain_expires_at) < Date.now(), name: d.domain_registered_name || host, registrar: String(d.domain_registrar || '') } : null }),
  };
}
