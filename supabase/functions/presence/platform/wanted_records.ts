// ── The records a domain should have: the one place that adds a change to the list ──
// presence_dns_zones keeps, for each site, every record its owner decided on (a domain repair reads
// it) and presence_dns_zone_history each version of it. The records screen (routes/dns_records.ts)
// and an applied plan (routes/foundations.ts) write to it once their change is live: read the list,
// put the change in, save the whole list back. Builder item 677 (finding F22): a read that failed was
// taken for an empty list, so one change replaced every record on it with the one just made, and
// nobody was told. A list that can't be read is left as it is, and so is its history; the caller
// then says the change is live but isn't on the list.
import { svc } from '../lib/db.ts';
import { mergeDesired, sameRecord } from './managed_dns.ts';
import type { DnsRecord } from './dns.ts';

/** Put a change that is already live on the domain's list. False when the list couldn't be read or
 *  saved: nothing on it was replaced, and the caller says so. */
export async function noteWanted(siteId: string, domain: string, change: { applied: DnsRecord[]; removed?: DnsRecord[]; source: string; note: string }): Promise<boolean> {
  const missed = (what: string) => { console.error(`[dns] ${what} the wanted records of site ${siteId}: a live change isn't on the list`); return false; };
  const q = await svc(`presence_dns_zones?site_id=eq.${siteId}&select=records&limit=1`).catch(() => null);
  const row = q && q.ok && Array.isArray(q.json) ? q.json[0] ?? { records: [] } : null;   // no row is a domain with no list yet
  if (!row || !Array.isArray(row.records)) return missed('couldn’t read');
  const kept = (row.records as Array<DnsRecord & { source?: string }>).filter((x) => !(change.removed || []).some((r) => sameRecord(x, r)));
  const records = change.applied.length ? mergeDesired(kept, change.applied, change.source) : kept;
  const w = await svc('presence_dns_zones?on_conflict=site_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ site_id: siteId, domain, records }) }).catch(() => null);
  if (!w || !w.ok) return missed('couldn’t save');
  await svc('presence_dns_zone_history', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ site_id: siteId, records, note: change.note }) }).catch(() => null);
  return true;
}
