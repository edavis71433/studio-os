// ── Builder item 553: a domain that forwards to a site is watched like its main domain ─────
// A second domain that sends its visitors on to a site, such as the client's old name kept so
// old links and Google's history carry over (item 174), had no renewal watch and no padlock
// watch: the daily round looked at each site's main domain only (whole-product check of Nov 29
// 2026, going-live gap 8). If the old name lapses, every old link stops, silently. Now the round
// takes each forward too (commerce/lifecycle.ts checkOneDomain): its registration record and the
// same reminder ladder, and whether the site's padlock covers it. What it saw is kept on the
// site (presence_sites.forward_checks, migration 0355) for Home and the Domains page. Pure.

/** At most this many forwarding domains are looked at per site in one round. */
export const FORWARDS_PER_ROUND = 5;

/** One forwarding domain as the daily round last saw it. */
export interface ForwardCheck {
  /** the name without "www.": oldname.com */
  domain: string;
  /** the names the site carries for it: oldname.com and www.oldname.com */
  names: string[];
  /** how the registration lookup went today: ok, not_found or failed */
  lookup: 'ok' | 'not_found' | 'failed';
  expires_at: string | null;
  registrar: string;
  /** on: covered by the site's padlock; waiting: points here, not covered yet; not_pointing: the client's side */
  padlock: 'on' | 'waiting' | 'not_pointing';
  /** since when it has pointed here with no padlock, for "stuck a day" */
  pending_since: string | null;
  /** the record keeping its padlock off, in words, when one does */
  blocked_by: string | null;
  checked_at: string;
}

/** Pure: the forwards in groups, a name and its "www." twin together, in order, at most `cap`.
 *  Builder item 747 (review Dec 13, L06 #13): with more than `cap`, the sixth and later were never
 *  watched; `start` (the day's number times the cap) moves the window along, so each is watched in turn. */
export function forwardGroups(forwards: readonly string[], cap = FORWARDS_PER_ROUND, start = 0): Array<{ domain: string; names: string[] }> {
  const groups = new Map<string, Set<string>>();
  for (const raw of forwards || []) {
    const n = String(raw || '').toLowerCase().replace(/\.$/, '');
    if (!n) continue;
    const key = n.startsWith('www.') ? n.slice(4) : n;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(n);
  }
  const all = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const n = all.length, from = n > cap && Number.isFinite(start) ? ((Math.trunc(start) % n) + n) % n : 0;
  return [...all.slice(from), ...all.slice(0, from)].slice(0, Math.max(0, cap)).sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, names]) => ({ domain, names: [...names].sort() }));
}

/** Pure: does the certificate cover this name, its own name or a wildcard one level up? */
export function certCovers(certNames: readonly string[], name: string): boolean {
  const n = String(name || '').toLowerCase();
  return (certNames || []).some((c) => {
    const x = String(c || '').toLowerCase();
    return x === n || (x.startsWith('*.') && n.endsWith(x.slice(1)) && !n.slice(0, -(x.length - 1)).includes('.'));
  });
}

/** Pure: one forward's padlock, from which of its names point here and the site's certificate.
 *  A certificate that lists no names is taken as covering them, as the main checklist does. */
export function forwardPadlock(i: { pointing: readonly string[]; certOn: boolean; certNames: readonly string[]; prevSince: string | null; nowIso: string }): { padlock: ForwardCheck['padlock']; pending_since: string | null } {
  if (!i.pointing.length) return { padlock: 'not_pointing', pending_since: null };
  const covered = i.certOn && (!(i.certNames || []).length || i.pointing.every((n) => certCovers(i.certNames, n)));
  return covered ? { padlock: 'on', pending_since: null } : { padlock: 'waiting', pending_since: i.prevSince || i.nowIso };
}

/** Pure: the words for a forwarding domain's renewal reminder. Its lapse doesn't take the website
 *  down, so it says what does stop (old links) and that letting it go is a fine choice. */
export function forwardExpiryWords(domain: string, main: string, daysLeft: number, registrar: string): { when: string; headline: string; body: string; after: string } {
  const when = daysLeft < 0 ? 'has expired' : daysLeft === 0 ? 'expires today' : daysLeft === 1 ? 'expires tomorrow' : `expires in ${daysLeft} days`;
  const at = registrar ? ` at ${registrar}` : '';
  const after = daysLeft < 0
    ? `Old links and bookmarks to it stop working now. Most registrars hold an expired domain for about 30 days, so it can usually still be renewed at the normal price. Your website at ${main} isn’t affected.`
    : `Renewing it keeps old links and bookmarks working, and turning on auto-renew at the registrar is the calm option. If you don’t need it any more, you can let it go: your website at ${main} isn’t affected.`;
  return { when, headline: `Your other domain ${when}`, body: `${domain}, which sends visitors on to ${main}, ${when}${at}. ${after}`, after };
}

/** Pure: the saved forwards, tidied for reading (the column is jsonb, so nothing is trusted). */
export function forwardChecksOf(raw: unknown): ForwardCheck[] {
  if (!Array.isArray(raw)) return [];
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return raw.filter((f) => f && typeof f === 'object' && typeof (f as { domain?: unknown }).domain === 'string').slice(0, 10).map((f) => {
    const x = f as Record<string, unknown>;
    return {
      domain: String(x.domain).toLowerCase(),
      names: Array.isArray(x.names) ? x.names.map((n) => String(n).toLowerCase()) : [String(x.domain).toLowerCase()],
      lookup: x.lookup === 'ok' || x.lookup === 'not_found' ? x.lookup : 'failed',
      expires_at: str(x.expires_at), registrar: str(x.registrar) || '',
      padlock: x.padlock === 'on' || x.padlock === 'waiting' ? x.padlock : 'not_pointing',
      pending_since: str(x.pending_since), blocked_by: str(x.blocked_by), checked_at: str(x.checked_at) || '',
    };
  });
}
