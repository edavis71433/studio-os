// ── The address of a website on its own host: typed, looked up, changed (builder item 945) ──────
// It can be typed on its card on Sites, on the customer's page, or where its ownership is proved on its website page.
// Where the website is comes from one rule, lib/portal_address.ts elsewhereHost. This is what the doors and the daily
// domain round share, so an address typed in one place is checked, watched and taken off as one typed in another.
// Loads with the step that needs it, never when the server wakes.
import { json } from '../../_shared/http.ts';
import { assertPublicHttpUrl } from '../../_shared/tools/url_guard.ts';
import { svc, readAll, ReadFailed } from './db.ts';
import { sameSiteName } from './old_addresses.ts';
import { elsewhereHost, forgetRecordedAddress, freeAddressFrom, moveRecordedAddress, OLD_ADDRESS_FACTS, readRecordedAddress, recordedHost, type RecordedAddress } from './portal_address.ts';
import { leaveOut } from './trash_quiet.ts';

type Row = { id: string; edition?: string | null; custom_domain?: string | null };
/** `studio_only`: the address is on the customer's record alone, kept there when the page said nobody is emailed, so its
 *  reminders go to the studio and not to the client until the owner asks for that. */
export type Placed<T> = T & { studio_only?: true };

/** The row with the domain the rule says it has: none at a builder's free address, where the domain is the builder's.
 *  One hosted here keeps its own. Pure. */
function placed<T extends Row>(row: T, kept: RecordedAddress | null): Placed<T> {
  if (row.edition !== 'monitor') return row;
  const at = elsewhereHost(row, kept), host = freeAddressFrom(at) ? '' : at;
  return { ...row, custom_domain: host || null, ...(host && host !== recordedHost({ domain: row.custom_domain }) ? { studio_only: true as const } : {}) };
}
/** The same for one website, its record read now. Throws when that can't be read: it is never "no address". */
export async function atItsAddress<T extends Row>(row: T): Promise<Placed<T>> {
  if (row.edition !== 'monitor') return row;
  const kept = await readRecordedAddress(row.id);
  if (kept === 'failed') throw new ReadFailed('their website’s address');
  return placed(row, kept);
}

/** What somebody typed as a website's address, checked the one way at every place it is typed: a web address, one the
 *  public can reach, and not on another website here. `siteId`: the website it is for, null before that is made. */
export async function typedAddress(typed: unknown, siteId: string | null, cors: Record<string, string>): Promise<{ host: string; no: null } | { host: ''; no: Response }> {
  const no = (error: string, message: string, status: number) => ({ host: '' as const, no: json({ error, message }, status, cors) });
  const raw = String(typed || '').trim();
  let host = '';
  try { host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase().replace(/\.$/, ''); } catch { /* said below */ }
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(host)) return no('bad_address', 'Type their website’s address, like pineandpour.com.', 400);
  try { await assertPublicHttpUrl(`https://${host}/`); } catch { return no('bad_address', 'That isn’t a public website. Use the address people type to reach it.', 400); }
  const taken = await svc(`presence_sites?custom_domain=eq.${encodeURIComponent(host)}${siteId ? `&id=neq.${siteId}` : ''}&select=id&limit=1`).catch(() => null);
  if (!taken || !taken.ok || !Array.isArray(taken.json)) return no('read_failed', 'We couldn’t check that address just now, so nothing changed. Try again in a moment.', 502);
  return taken.json[0] ? no('taken_here', 'That address is already on another website here.', 409) : { host, no: null };
}

/** The address just put on record from the customer's page goes on its card on Sites too, where the reminders are said
 *  to go to the client as well: the page says so. Both or neither: when it doesn't save, the record goes again. */
export async function keepOnItsCard(siteId: string, kept: string, host: string): Promise<boolean> {
  const w = await svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', body: JSON.stringify({ custom_domain: host, ...OLD_ADDRESS_FACTS }) }).catch(() => null);
  if (!w || !w.ok) { await forgetRecordedAddress(siteId); return false; }
  return kept === host || await moveRecordedAddress(siteId, host);   // a record that held something that is no address
}

/** On its website page it is connected at another address, or disconnected (`host` ''): the address on its card goes
 *  along, when it has one, and what the daily round read about the old name goes. Asked before the record changes;
 *  false when it didn't save, and then the record stays as it is too. A website hosted here is left alone. */
export async function addressFollows(site: Row, kept: RecordedAddress | null, host: string): Promise<boolean> {
  if (site.edition !== 'monitor' || sameSiteName(elsewhereHost(site, kept), host)) return true;
  const w = await svc(`presence_sites?id=eq.${site.id}`, { method: 'PATCH', body: JSON.stringify({ ...(site.custom_domain ? { custom_domain: host || null } : {}), ...OLD_ADDRESS_FACTS }) }).catch(() => null);
  return !!w && !!w.ok;
}

export type DueDomain = { id: string; client_id: string; custom_domain: string; netlify_site_id?: string | null; edition?: string | null; cert_pending_since?: string | null; forward_checks?: unknown; domain_checked_at?: string | null; studio_only?: true };
/** The websites whose domain is due its daily look, at most `limit`: never looked at first, then the longest since. One
 *  on its own host is looked up where the rule says it is, on its card or on the customer's record alone. While the
 *  records can't be read those wait for the next round, unmarked, and the ones hosted here go on. One with no domain of its
 *  own (a builder's free address, or ours left on its card) is passed over and has had its look for today, so it never
 *  holds the place of another; what an earlier look read about it goes. */
export async function domainsDue(trashed: Set<string>, staleBefore: string, limit: number): Promise<DueDomain[]> {
  type Kept = RecordedAddress & { site_id: string };
  const kept = await readAll<Kept>('presence_monitor_connections?select=site_id,domain,url', { order: 'site_id.asc', tiebreak: 'site_id', what: 'the addresses on record' })
    .then((r) => new Map(r.rows.map((x) => [String(x.site_id), x])), () => null);
  const due = `or=(domain_checked_at.is.null,domain_checked_at.lt.${encodeURIComponent(staleBefore)})`;
  const cols = `&select=id,client_id,custom_domain,netlify_site_id,edition,cert_pending_since,forward_checks,domain_checked_at&order=domain_checked_at.asc.nullsfirst,id.asc&limit=${limit * 5 + Math.max(0, trashed.size - 100)}`;   // more than are looked at: some are passed over, and leaveOut names a hundred in the Trash
  const paths = [`presence_sites?custom_domain=not.is.null&${due}${kept ? '' : '&edition=neq.monitor'}${leaveOut('id', trashed)}${cols}`];
  const ids = [...(kept || [])].filter(([id, r]) => !trashed.has(id) && recordedHost(r)).map(([id]) => id);
  for (let i = 0; i < ids.length; i += 100) paths.push(`presence_sites?id=in.(${ids.slice(i, i + 100).join(',')})&edition=eq.monitor&custom_domain=is.null&status=not.in.(archived,deleting)&${due}${cols}`);   // one that was closed has no card address any more, and its record isn't looked up again
  const found: DueDomain[] = [];
  for (const p of paths) { const q = await svc(p).catch(() => null); if (q && Array.isArray(q.json)) found.push(...q.json as DueDomain[]); }
  const at = (s: DueDomain) => Date.parse(String(s.domain_checked_at || '')) || 0;
  const all = found.filter((s) => !trashed.has(String(s.id))).map((s) => placed(s, kept?.get(String(s.id)) || null) as DueDomain), passed = all.filter((s) => !s.custom_domain).map((s) => s.id);
  if (passed.length) await svc(`presence_sites?id=in.(${passed.join(',')})`, { method: 'PATCH', body: JSON.stringify({ ...OLD_ADDRESS_FACTS, domain_checked_at: new Date().toISOString() }) }).catch(() => null);
  return all.filter((s) => s.custom_domain).sort((a, b) => at(a) - at(b) || (a.id < b.id ? -1 : 1)).slice(0, limit);
}
