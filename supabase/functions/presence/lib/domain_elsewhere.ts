// ── The domain of a website on its own host, in plain words (builder item 944) ──────────────────
// Home's Fix and the Domain & email sheet spoke to every website as one hosted here: connect a domain, add these
// records. On its own host that is untrue, and the records would point a working website at a host with nothing on it.
// These say who its domain is with, when it runs out and where to renew it. Nothing here changes any of it.
// Loads with the sheet, never when the server wakes.
import { json } from '../../_shared/http.ts';
import { svc } from './db.ts';
import { whereToGo } from './rdap.ts';
import { dayWords, LONG_DAY } from './day_in.ts';
import { DOMAIN_SOON_DAYS, endOn } from '../agency/needs_dates.ts';
import { studioSiteFor } from './client_reach.ts';
import { studioZone } from './studio_clock.ts';
import { freeAddressFrom } from './portal_address.ts';
import { whereWatched } from '../ops/report_watched.ts';
import type { SiteRow } from './site.ts';

/** What the daily round last read about a domain: who it is with, when it runs out, and how that read went. */
export interface DomainRead { domain_registrar?: string | null; domain_expires_at?: string | null; domain_lookup_status?: string | null }
/** `host`: '' when nobody gave an address, null when that couldn't be read. */
export interface Elsewhere { host: string | null; lines: string[]; sign_in: { href: string; words: string } | null }

/** "runs out on January 3, 2027, in 12 days", counted on the studio's calendar. '' when the day isn't known. Pure. */
function endWords(at: unknown, nowIso: string, zone?: string | null): string {
  const e = endOn(at, nowIso, zone);
  if (!e) return '';
  const day = dayWords(e.on, zone, LONG_DAY), days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  return e.days < 0 ? `ran out on ${day}, ${days(-e.days)} ago` : !e.days ? `runs out today, ${day}` : `runs out on ${day}${e.days <= DOMAIN_SOON_DAYS ? `, in ${days(e.days)}` : ''}`;
}

/** The card's lines and the way in at the company the domain is with. `read` is null when it couldn't be read. Pure. */
export function elsewhereWords(host: string | null, read: DomainRead | null, nowIso: string, zone?: string | null): Elsewhere {
  if (!host) return { host, sign_in: null, lines: [host === null ? 'We couldn’t read the website’s address just now. Open this again in a moment.' : 'There’s no website address on record, so there’s no domain to look after here.'] };
  const lines = [`The website is at ${host}, on its own host. Nothing here changes where it points.`], free = freeAddressFrom(host);
  if (free) return { host, sign_in: null, lines: [...lines, `The address is a free one from ${free}, so there’s no domain to renew.`] };
  if (!read) return { host, sign_in: null, lines: [...lines, 'We couldn’t read what is known about its domain just now. Open this again in a moment.'] };
  const at = whereToGo(read.domain_registrar, '').renew_at, end = endWords(read.domain_expires_at, nowIso, zone);
  if (at) lines.push(end ? `The domain is with ${at.company} and ${end}.` : `The domain is with ${at.company}. We couldn’t read when it runs out: they can say.`, at.path ? `Renew it there, under ${at.path}.` : 'Renew it there.');
  else if (end) lines.push(`The domain ${end}. We couldn’t read who it is with: renew it at the company it was bought from.`);
  else lines.push(read.domain_lookup_status ? 'We couldn’t read who the domain is with, or when it runs out. The company it was bought from can say.'
    : 'Who the domain is with, and when it runs out, is looked up once a day. It shows here after the first look.');
  return { host, lines, sign_in: at?.sign_in ? { href: at.sign_in, words: `Sign in to ${at.company}` } : null };
}

/** The same for one website, read now. */
export async function elsewhereDomain(site: SiteRow, nowIso: string): Promise<Elsewhere> {
  const [at, row, zone] = await Promise.all([
    whereWatched(site),
    svc(`presence_sites?id=eq.${site.id}&select=domain_registrar,domain_expires_at,domain_lookup_status&limit=1`).catch(() => null),
    studioSiteFor(site.id).then((s) => studioZone(s || site.id)).catch(() => ''),
  ]);
  return elsewhereWords(at.host, row && row.ok && Array.isArray(row.json) ? (row.json[0] as DomainRead | undefined) || null : null, nowIso, zone);
}

/** What every door that connects a domain here answers for one of these websites. */
export const notConnectedHere = (cors: Record<string, string>) => json({ error: 'hosted_elsewhere', message: 'This website is on its own host, so there’s no domain to connect here and there are no records to add.' }, 409, cors);
