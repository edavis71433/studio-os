// ── GET /analytics/robots: who reads this site, from the host's own counts (builder item 374) ──
// The AI tools that read the site last week, by name; the search engines; the other robots;
// and the addresses people and robots asked for that the site doesn't have. lib/host_reads.ts
// has the rules and says why. The host is asked only when the kept read is a day old (an hour
// after a failed ask), and only from here: when someone opens the site's Analytics. Never on a
// visit to the site. A Designer is refused it before this runs (it isn't on their list): it is
// the business's numbers.
import { json } from '../../_shared/http.ts';
import { svc } from '../lib/db.ts';
import type { SiteRow } from '../lib/site.ts';
import { publishedOnce } from '../lib/site_live.ts';
import { netlifyConfigured, observabilityQuery } from '../lib/netlify.ts';
import { readReservedJson, writeReservedJson, RESERVED_NAMES } from '../lib/reserved_store.ts';
import { hostQuestions, composeRead, keepAsk, asKept, needsRead, hostReadsView, HOST_READS_DAYS } from '../lib/host_reads.ts';
import type { Answers, HostReadsKept } from '../lib/host_reads.ts';
import { sitePagesNow } from './old_addresses.ts';

const DAY_MS = 86_400_000;
const rows = (r: { ok?: boolean; json?: unknown } | null | undefined): any[] => (r && r.ok !== false && Array.isArray(r.json) ? r.json as any[] : []);

/** Ask the host the five questions about the last week, all at once. Never throws. */
export async function askHost(netlifySiteId: string, nowMs: number) {
  const from = nowMs - HOST_READS_DAYS * DAY_MS;
  const qs = hostQuestions();
  const got = await Promise.all(qs.map((q) => observabilityQuery(netlifySiteId, q.kind, q.query, from, nowMs)));
  const answers: Answers = {};
  qs.forEach((q, i) => { answers[q.key] = { ok: got[i].ok, json: got[i].json, why: got[i].why }; });
  return composeRead(answers, new Date(nowMs).toISOString());
}

// Two pages opened at once share one ask instead of asking the host twice.
const asking = new Map<string, Promise<HostReadsKept>>();
/** The kept read, asking the host first when it's time. Never throws. */
export async function hostReadsOf(site: SiteRow, nowMs = Date.now()): Promise<HostReadsKept | null> {
  const kept = asKept(await readReservedJson(site.id, RESERVED_NAMES.hostReads));
  if (!needsRead(kept, nowMs) || !site.netlify_site_id) return kept;
  const going = asking.get(site.id);
  if (going) return going;
  const p = (async () => {
    const result = await askHost(site.netlify_site_id!, nowMs);
    const next = keepAsk(kept, result, new Date(nowMs).toISOString());
    await writeReservedJson(site.id, RESERVED_NAMES.hostReads, next, 'host-reads');
    return next;
  })().catch(() => keepAsk(kept, { read: null, why: 'unreadable' }, new Date(nowMs).toISOString())).finally(() => asking.delete(site.id));
  asking.set(site.id, p);
  return p;
}

export async function handleHostReads(site: SiteRow, cors: Record<string, string>) {
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  // a site on someone else's host: its readers are counted there, not here
  if (site.edition === 'monitor') return json({ data: { state: 'elsewhere' } }, 200, headers);
  if (!site.netlify_site_id || site.status === 'archived' || !publishedOnce(site)) return json({ data: { state: 'not_live' } }, 200, headers);
  if (!netlifyConfigured()) return json({ data: { state: 'off' } }, 200, headers);
  const [kept, own, fwQ, setQ] = await Promise.all([
    hostReadsOf(site),
    sitePagesNow(site),
    svc(`presence_redirects?site_id=eq.${site.id}&select=from_path,to_path&limit=1000`).catch(() => null),
    svc(`presence_settings?site_id=eq.${site.id}&select=ai_crawlers&limit=1`).catch(() => null),
  ]);
  const forwards = rows(fwQ).map((x) => ({ from_path: String(x.from_path), to_path: String(x.to_path) }));
  const aiAllowed = rows(setQ)[0]?.ai_crawlers !== false;
  const view = hostReadsView(kept, own, forwards, aiAllowed);
  // without the forwards, a missing address may already be forwarded: say nothing rather than that
  if (view.state === 'ok' && (!fwQ || !fwQ.ok)) { view.missing = []; view.missing_more = 0; }
  return json({ data: view }, 200, headers);
}
