// ── A client's news says what is true now (builder items 1039, 1062 and 1072, Dec 27 2026) ──
// The bell in a client's portal is read from the project's log, and a line there keeps the words it was written with.
// So a to-do hidden from them, a step taken off, a file no longer shared and an OK taken back were still named there,
// and a typo mended on the step stayed in the bell. Here each line is held against the thing it is about: a thing that
// is gone or not theirs to see takes its line with it, and one that stands goes by the name it has now. Its own file,
// so it loads when there is news to look at.
import { svc } from './db.ts';

type Row = Record<string, unknown>;
type News = { kind?: unknown; detail?: Row | null };
type About = { key: string; table: string; more: string; kinds: RegExp; stands: (r: Row, kind: string) => boolean };
const ABOUT: About[] = [
  { key: 'task_id', table: 'presence_tasks', more: ',status,client_action_required', kinds: /^(task_created|task_status_change|client_action)$/,
    stands: (r, kind) => kind !== 'client_action' || r.client_action_required === true || r.status === 'done' },   // "for you" only while it is theirs, or they did it
  { key: 'milestone_id', table: 'presence_milestones', more: ',status', kinds: /^milestone_(created|completed)$/, stands: (r, kind) => kind !== 'milestone_completed' || r.status === 'complete' },
  { key: 'approval_id', table: 'presence_approvals', more: ',status', kinds: /^approval_(requested|decided)$/, stands: (r) => r.status !== 'superseded' },   // taken back, or asked again since: that one has its own line
  { key: 'survey_id', table: 'presence_surveys', more: ',status', kinds: /^survey_requested$/, stands: (r) => r.status === 'active' },
  { key: 'deliverable_id', table: 'presence_deliverables', more: ',status', kinds: /^deliverable_added$/, stands: (r) => r.status === 'shared' },
];
const STEP = 100;   // ids in one address
const idOf = (e: News, key: string) => String((e.detail || {})[key] ?? '');

/** The rows these ids name, or null when it couldn't be read. */
async function readThem(siteId: string, a: About, ids: string[]): Promise<Map<string, Row> | null> {
  const parts: string[][] = [];
  for (let i = 0; i < ids.length; i += STEP) parts.push(ids.slice(i, i + STEP));
  const got = await Promise.all(parts.map((p) => svc(`${a.table}?id=in.(${p.join(',')})&site_id=eq.${siteId}&deleted_at=is.null&client_visible=is.true&select=id,title${a.more}`).catch(() => null)));
  if (got.some((r) => !r?.ok || !Array.isArray(r.json))) return null;
  return new Map(got.flatMap((r) => r!.json as Row[]).map((r) => [String(r.id), r]));
}

/** The events of one studio's projects as a client may read them now. A line that names no thing stays as it is; one
 *  whose thing couldn't be looked up stays without its name, since it may be hidden from them by now. */
export async function newsNow<T extends News>(siteId: string, events: T[]): Promise<T[]> {
  const found = new Map<About, Map<string, Row> | null>();
  await Promise.all(ABOUT.map(async (a) => {
    const ids = [...new Set(events.filter((e) => a.kinds.test(String(e.kind))).map((e) => idOf(e, a.key)).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
    if (ids.length) found.set(a, await readThem(siteId, a, ids));
  }));
  return events.flatMap((e) => {
    const kind = String(e.kind), a = ABOUT.find((x) => x.kinds.test(kind));
    if (!a || !found.has(a) || !idOf(e, a.key)) return [e];
    const rows = found.get(a);
    if (!rows) { const { title: _t, ...rest } = e.detail || {}; return [{ ...e, detail: rest }]; }
    const r = rows.get(idOf(e, a.key));
    if (!r || !a.stands(r, kind)) return [];
    const title = String(r.title ?? '').trim();
    return [title && (e.detail || {}).title !== undefined && (e.detail || {}).title !== title ? { ...e, detail: { ...e.detail, title } } : e];
  });
}

/** How many of these are new to a reader who last looked at `lastSeen`. Only those are held against what is there now. */
export async function newsCount(siteId: string, events: (News & { created_at?: unknown })[], lastSeen: unknown): Promise<number> {
  const fresh = events.filter((e) => !lastSeen || String(e.created_at) > String(lastSeen));
  return fresh.length ? (await newsNow(siteId, fresh)).length : 0;
}
