// ── Builder item 1442: what the spam checks held back this week, as one line on Home ──
// A message filed as spam told nobody: no email, no line, and after 30 days it was gone. The checks
// can guess wrong (lib/form_check.ts), so each site with something new in Spam is one calm line, until
// somebody has looked (the Inbox's Spam list, or Done on Home) or the week is over. What the owner
// marked as spam, and what came from an address they marked, is their own call and no line.
// "Looked at" is the row's own status, read instead of new; Not spam makes it new again.
import { json } from '../../_shared/http.ts';
import { svc } from './db.ts';

export const SPAM_WEEK_DAYS = 7;
const READ_MAX = 1000;
const UUID = /^[0-9a-f-]{36}$/i;
const OWN_CALL: ReadonlySet<string> = new Set(['owner', 'marked_before']);
export interface SpamWeek { site_id: string; count: number; newest: string; at: string }
type Row = { id: string; site_id: string; created_at: string; why?: string | null };

/** One entry a site, from its rows newest first. Pure. */
export function shapeSpamWeek(rows: Row[]): SpamWeek[] {
  const by = new Map<string, SpamWeek>();
  for (const r of rows || []) {
    if (!r || !r.why || OWN_CALL.has(String(r.why))) continue;
    const got = by.get(String(r.site_id));
    if (got) got.count++;
    else by.set(String(r.site_id), { site_id: String(r.site_id), count: 1, newest: String(r.id), at: String(r.created_at || '') });
  }
  return [...by.values()];
}

/** What the checks held back on these sites in the last week and nobody has looked at. A read that fails is no line. */
export async function spamThisWeek(siteIds: string[], nowMs = Date.now()): Promise<SpamWeek[]> {
  const ids = [...new Set((siteIds || []).filter((x) => UUID.test(String(x))))];
  if (!ids.length) return [];
  const since = new Date(nowMs - SPAM_WEEK_DAYS * 86400_000).toISOString();
  const whose = ids.length === 1 ? `eq.${ids[0]}` : `in.(${ids.join(',')})`;
  const r = await svc(`presence_form_submissions?site_id=${whose}&spam=eq.true&status=eq.new&created_at=gte.${encodeURIComponent(since)}&select=id,site_id,created_at,why:fields->__spam->>reason&order=created_at.desc&limit=${READ_MAX}`).catch(() => null);
  return r && r.ok && Array.isArray(r.json) ? shapeSpamWeek(r.json as Row[]) : [];
}

/** "1 message went to Spam this week" */
export const spamWeekWords = (n: number): string => `${n === 1 ? '1 message' : `${n} messages`} went to Spam this week`;
/** Where the line goes: that site's Spam list. */
export const spamWeekHref = (siteId?: string | null): string => `/inbox.html${siteId ? `?client=${encodeURIComponent(siteId)}` : ''}#enquiries?show=spam`;

/** The same line in a website's own list (routes/workspace.ts). News, not an ask: counted live, never stored, gone once
 *  somebody has looked in Spam or the week is over. Null when there is nothing. */
export async function spamNotice(siteId: string) {
  const s = (await spamThisWeek([siteId]))[0];
  return s ? {
    id: 'spam-week', kind: 'spam_week', period: null, dismissible: false, tier: 'update' as const, priority: false,
    headline: `${spamWeekWords(s.count)}. Have a look.`,
    body: s.count === 1 ? 'Nobody was emailed about it. If it is from a real person, press Not spam.' : 'Nobody was emailed about them. If one is from a real person, press Not spam.',
    href: spamWeekHref(),
  } : null;
}

/** POST /forms/inbox/:id { spam_seen: true }: this one, and what was held back before it, has been looked at.
 *  One that arrived since keeps its line. */
export async function handleSpamSeen(siteId: string, id: string, cors: Record<string, string>): Promise<Response> {
  const cur = await svc(`presence_form_submissions?id=eq.${id}&site_id=eq.${siteId}&spam=eq.true&select=created_at&limit=1`);
  const at = cur.ok && Array.isArray(cur.json) ? (cur.json as Array<{ created_at?: string }>)[0]?.created_at : null;
  if (!at) return json({ error: 'not_found' }, 404, cors);
  const w = await svc(`presence_form_submissions?site_id=eq.${siteId}&spam=eq.true&status=eq.new&created_at=lte.${encodeURIComponent(at)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'read' }) });
  return w.ok ? json({ data: { ok: true } }, 200, cors) : json({ error: 'write_failed', message: 'That didn’t save. Please try again.' }, 502, cors);
}
