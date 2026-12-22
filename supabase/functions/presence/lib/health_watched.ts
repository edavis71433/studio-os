// ── Website health for a website on its own host (builder item 947) ─────────────────────────────
// The card was put together as for a website built and published here, out of the empty draft kept in the app:
// "Your website isn't published yet", "Connect a domain", "You have unpublished changes". For one on its own host it
// says what is watched there: whether it answers and how much of the month it did, its padlock, its domain, the email
// on that domain and, once it is proved to be theirs, Google's speed test and what the daily look at its pages found.
// A fact nobody knows is left out, as on the card of a website hosted here; one that couldn't be read is said.
// Loads with the card, never when the server wakes.
import { svc, ReadFailed } from './db.ts';
import { buildWebsiteHealth, check, uptimeWords, type HealthCheck, type LaunchItem, type WebsiteHealth } from './website_health.ts';
import { elsewhereWords, type DomainRead, type Elsewhere } from './domain_elsewhere.ts';
import { newestScore } from './speed_score.ts';
import { DOWN_THRESHOLD } from './site_live.ts';
import { studioSiteFor } from './client_reach.ts';
import { studioZone } from './studio_clock.ts';
import { daysLeft, DOMAIN_SOON_DAYS, PADLOCK_SOON_DAYS } from '../agency/needs_dates.ts';
import { domainStatus } from '../agency/sites.ts';
import { checkedSecurely, whereWatched } from '../ops/report_watched.ts';
import { freeAddressFrom } from './portal_address.ts';
import { readZone, bareDomain, type DnsRecord } from '../platform/dns.ts';
import { emailFacts } from '../platform/email_providers.ts';
import { CONNECTED_PROVIDERS } from '../connected/providers.ts';
import { TOOLS_BASE_URL } from '../../_shared/tools/config.ts';
import type { HealthMemory } from './health_memory.ts';
import type { SiteRow } from './site.ts';

type Memory = { memory: HealthMemory | null; ready: boolean };
/** `address` is where the website is, for the PDF. `pages` is the daily look at its own pages, made once somebody proved it
 *  is theirs: read, not come round yet, never made, or made and not readable just now. */
export type WatchedHealth = WebsiteHealth & { content_performance: null; memory: HealthMemory | null; memory_ready: boolean; address: string; pages: 'read' | 'soon' | 'never' | 'unread' };
type Row = DomainRead & { cert_expires_at?: string | null; uptime_ok?: boolean | null; uptime_fail_streak?: number | null; uptime_checked_at?: string | null; domain_statuses?: string[] | null };

/** The domain, for the list: how long it has left, who it is with and the way in there. The registry's own word comes first: a
 *  lapsed domain's date can jump a year ahead. Null when its end isn't known. Pure. */
function domainCheck(host: string, read: Row, said: Elsewhere, now: string, zone: string): HealthCheck | null {
  const why = said.lines.slice(1).join(' '), way = said.sign_in ? { label: said.sign_in.words, href: said.sign_in.href } : undefined;
  const st = domainStatus({ ...read, site_id: '', name: '', custom_domain: host, edition: 'monitor' }, now, zone), left = daysLeft(read.domain_expires_at, now, zone);
  if (st.key === 'registry') return check(`Your domain: ${st.words.charAt(0).toLowerCase()}${st.words.slice(1)}`, 'That is what its registry says, so ask the company the domain is with today.', 'attention', way);
  if (left === null) return null;
  const soon = left <= DOMAIN_SOON_DAYS;
  return check(left < 0 ? 'Your domain has run out' : !left ? 'Your domain runs out today' : soon ? `Your domain runs out in ${left} day${left === 1 ? '' : 's'}` : 'Your domain is registered', why, soon ? 'attention' : 'ok', soon ? way : undefined);
}

/** Does it answer? One missed check is said as one, never as an outage: the alarms wait for two in a row. Pure. */
function answering(r: Row, now: string): HealthCheck | null {
  if (typeof r.uptime_ok !== 'boolean') return null;
  return r.uptime_ok ? check('Your website is online right now', uptimeWords(now, r.uptime_checked_at), 'ok')
    : (Number(r.uptime_fail_streak) || 0) >= DOWN_THRESHOLD ? check('Your website isn’t answering right now', 'It missed our last checks, so visitors may be seeing an error. The company that hosts it can say why. We look again every 15 minutes.', 'attention')
    : check('Your website didn’t answer our last check', 'One missed check is often a blip. We look again within 15 minutes.', 'attention');
}

export async function watchedHealth(site: SiteRow, now: string, memoryOf: (site: SiteRow, nowIso: string, hidden: boolean, from: string) => Promise<Memory>): Promise<WatchedHealth> {
  const at = await whereWatched(site), host = at.host || '', own = !!host && !freeAddressFrom(host), monthAgo = new Date(Date.parse(now) - 30 * 86_400_000).toISOString();
  if (at.host === null) throw new ReadFailed('the website’s address');
  const read = async <T>(path: string): Promise<T[] | null> => { const r = await svc(path).catch(() => null); return r && r.ok && Array.isArray(r.json) ? r.json as T[] : null; };
  const [rows, days, links, scores, zone, records, mem] = await Promise.all([
    read<Row>(`presence_sites?id=eq.${site.id}&select=uptime_ok,uptime_fail_streak,uptime_checked_at,domain_registrar,domain_expires_at,domain_lookup_status,domain_statuses,cert_expires_at&limit=1`),
    host ? read<{ checks: number; ok_checks: number }>(`presence_uptime_days?site_id=eq.${site.id}&day=gte.${monthAgo.slice(0, 10)}&select=checks,ok_checks&limit=40`) : null,
    read<{ provider_key: string; status: string; health: string | null }>(`presence_connections?site_id=eq.${site.id}&select=provider_key,status,health`),
    at.proven ? read<Record<string, unknown>>(`presence_speed_scores?site_id=eq.${site.id}&or=(phones.not.is.null,computers.not.is.null)&select=phones,computers,measured_at,reason&order=measured_at.desc&limit=1`) : null,
    studioSiteFor(site.id).then((s) => studioZone(s || site.id)).catch(() => ''),
    // look-ups nobody answered leave the email out: a record that couldn't be read is never a missing one
    own ? readZone(bareDomain(host), now).then((z: { records: DnsRecord[]; unread?: string[] }) => (z.unread?.length ? null : z.records)).catch(() => null) : null,
    // before the day it was proved, the daily check had only the empty draft to read
    at.proven ? memoryOf(site, now, false, String(at.kept?.verified_at || '')).catch((): Memory => ({ memory: null, ready: true })) : { memory: null, ready: true },
  ]);
  if (!rows || !rows[0]) throw new ReadFailed('what the checks found');
  const row = rows[0], up = host ? answering(row, now) : null, said = elsewhereWords(host, row, now, zone), domain = own ? domainCheck(host, row, said, now, zone) : null;

  const status: HealthCheck[] = up ? [up] : [];
  const made = (days || []).reduce((n, d) => n + (Number(d.checks) || 0), 0), got = (days || []).reduce((n, d) => n + (Number(d.ok_checks) || 0), 0);
  // the share is cut, never rounded up: one missed look in a thousand isn't 100%
  if (made >= 20) { const pct = Math.floor((got * 1000) / made) / 10; status.push(check(`Online ${pct}% of the last 30 days`, `${got} of our ${made} checks found it answering.${pct >= 99 ? '' : ' The company that hosts it can say why.'}`, pct >= 99 ? 'ok' : 'attention')); }
  if (domain) status.push(domain);

  // the same words as on the card of a website hosted here, for the three things that are the same
  const mail = records ? emailFacts(records, bareDomain(host)) : null, find = `${TOOLS_BASE_URL}/site-review?url=${encodeURIComponent(`https://${host}`)}`;
  const launch: LaunchItem[] = mail?.hasMail ? [{ step: 'Email authenticated', state: mail.hasSpf && mail.hasDmarc ? 'done' : 'todo' }] : [];
  const poor = (c: { status: string; health: string | null }) => ['attention', 'down'].includes(String(c.health));
  const connections = (links || []).filter((c) => c.status === 'connected' || ['expired', 'error', 'revoked'].includes(c.status) || poor(c))
    .map((c) => ({ label: CONNECTED_PROVIDERS.find((p) => p.key === c.provider_key)?.name || 'A connected service', state: c.status === 'connected' && !poor(c) ? 'ok' as const : 'attention' as const }));
  const same = buildWebsiteHealth({ now, site_status: 'live', has_unpublished_changes: false, publish_failed: false, last_published_at: null, missing_count: 0, missing_href: null, scheduled: false, launch, connections,
    contact_form_working: false, versions_saved: false, domain: null, google_speed: newestScore(scores), speed_check_href: find }).categories;
  const of = (key: string) => (same.find((c) => c.key === key)?.checks || []).map((c) => ({ ...c, why: c.why.replace(' and after each publish', '') }));   // nothing is published to it from here
  const ends = host ? daysLeft(row.cert_expires_at, now, zone) : null;
  const padlock = ends !== null && ends <= PADLOCK_SOON_DAYS ? [check(`Your website’s padlock ${ends < 0 ? 'has ended' : !ends ? 'ends today' : `ends in ${ends} day${ends === 1 ? '' : 's'}`}`, 'Without one, visitors see a warning in place of your website. The company that hosts it renews it, usually weeks before, so ask them about it.', 'attention')]
    : row.uptime_ok === true && host && checkedSecurely(at) ? [check('Your connection is secure', 'Each check goes over a secure (https) connection, and it answered.', 'ok')] : [];
  const categories = [
    { key: 'website_status', label: 'Website status', checks: status }, { key: 'speed', label: 'Speed', checks: of('speed') },
    { key: 'security', label: 'Security', checks: [...padlock, ...of('security')] }, { key: 'connections', label: 'Connections', checks: of('connections') },
  ].filter((c) => c.checks.length);

  const all = categories.flatMap((c) => c.checks), ok_count = all.filter((c) => c.state === 'ok').length, attention_count = all.length - ok_count;
  const overall = attention_count ? 'attention' : up ? 'healthy' : 'new', about = domain?.state === 'attention' ? '' : ' ' + said.lines.slice(1).join(' ');   // the domain, when the list below doesn't say it
  const pages = !at.proven ? 'never' : !mem.memory ? 'unread' : mem.memory.kept ? 'read' : 'soon';
  const looks = pages === 'soon' ? ' We also look at its pages once a day, and the first look hasn’t come round yet.' : pages === 'unread' ? ' We couldn’t read what the daily look at its pages found just now.' : '';
  return {
    overall, ok_count, attention_count, categories,
    headline: attention_count === 1 ? 'One thing could use a look.' : attention_count ? `${attention_count} things could use a look.` : up ? 'Your website is healthy.' : 'Nothing is checked yet.',
    summary: !host ? 'There’s no website address on record, so there’s nothing to check yet.'
      : !up ? `${host} is on its own host. We check every 15 minutes that it answers, and the first check hasn’t come round yet.${about}`
      : `${host} is on its own host, so we watch it from outside: whether it answers${own ? ', its padlock and its domain' : ' and its padlock'}.${about}${looks}`,
    content_performance: null, memory: mem.memory?.kept ? mem.memory : null, memory_ready: mem.ready, address: host ? `https://${host}` : '', pages,
  };
}
