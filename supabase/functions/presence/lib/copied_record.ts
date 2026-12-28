// ── The copy record's reads and writes (builder list item 145) ───────────────
// lib/site_layout.ts decides what counts as still copied (pure); these do the
// I/O: the record is ONE reserved row on the new site (lib/reserved_store.ts).
import { svc } from './db.ts';
import { readReservedJson, updateReservedJson, RESERVED_NAMES } from './reserved_store.ts';
import { normalizeCopied, joinCopied, holdsCopied, copiedLeftovers, copiedBlocker } from './site_layout.ts';
import type { CopiedRecord, CopiedStop } from './site_layout.ts';
import { copiedWordsLeft } from './copied_words.ts';
import { addToCopied } from './saved_pages.ts';
import type { MediaManifestEntry } from './serializer.ts';

/** The site's copy record, or null (none, unreadable, or malformed). */
export async function readCopied(siteId: string): Promise<CopiedRecord | null> {
  return normalizeCopied(await readReservedJson(siteId, RESERVED_NAMES.copiedFrom));
}

// ── Builder item 1231: the list first, then what is on it ──
// A copy writes in a dozen steps, and the server can be gone after any of them. So the record is begun before the first
// (startCopy), each part goes on it before the part lands (listFirst), and only the last step says it is finished
// (endCopy). `going` is a time: until then the copy may still be under way, so another press waits; after it, the next
// press goes on from what is there. Every part put on the list moves it on.
const GOING_MS = 120_000;
const goingUntil = () => new Date(Date.now() + GOING_MS).toISOString();
type CopyPart = Partial<Pick<CopiedRecord, 'sections' | 'media' | 'services' | 'questions' | 'setup' | 'ways'>>;

/** Begin a copy. 'busy': another may still be going, and nothing was changed. 'failed': the record couldn't be made, so
 *  nothing may be copied. 'again': one was cut off before it finished, or (`retry`) the same one is pressed again; `rec`
 *  is then the list of what that one brought. */
export async function startCopy(siteId: string, from: string, by: string, retry = false): Promise<{ state: 'new' | 'again' | 'busy' | 'failed'; rec: CopiedRecord | null }> {
  const seen: { rec: CopiedRecord | null; busy: boolean } = { rec: null, busy: false };
  const out = await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => {
    const rec = seen.rec = normalizeCopied(cur);
    seen.busy = !!rec?.going && Date.parse(rec.going) > Date.now();
    if (seen.busy) throw new Error('a copy is going');   // nothing is written
    return { ...(rec || { from, at: new Date().toISOString(), sections: [], media: [], kept: false }), going: goingUntil() };
  }, by);
  if (seen.busy) return { state: 'busy', rec: null };
  if (!out) return { state: 'failed', rec: null };
  const rec = seen.rec, again = !!rec && !rec.kept && (!!rec.going || (retry && rec.from === from));
  return { state: again ? 'again' : 'new', rec: again ? rec : null };
}
/** A part goes on the list before it lands. False: it couldn't, so the part stays out. `seen.was`: the list as it was,
 *  for dropCopiedPage when the part doesn't land after all. */
export async function listFirst(siteId: string, from: string, part: CopyPart, by: string, seen: { was?: CopiedRecord | null } = {}): Promise<boolean> {
  if (!Object.values(part).some((v) => v && Object.keys(v).length)) return true;
  return !!await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => {
    const next = joinCopied(seen.was = normalizeCopied(cur), from, new Date().toISOString(), part);
    return next.going ? { ...next, going: goingUntil() } : next;
  }, by);
}
/** The copy is over. `whole`: nothing of it is still to come; without it the next press goes on, at once. */
export async function endCopy(siteId: string, by: string, whole: boolean): Promise<void> {
  await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => {
    const { going: _, ...rec } = normalizeCopied(cur) || { from: '', at: new Date().toISOString(), sections: [], media: [], kept: false };
    return whole ? rec : { ...rec, going: new Date().toISOString() };
  }, by);
  await countAnew(siteId);
}
// the record isn't a change to the draft, so a count of what Publish waits for (lib/unfinished.ts) made while it landed goes
const countAnew = (siteId: string) => svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ unfinished_sections: null }) }).catch(() => null);

/** Builder list item 216: a page saved to the studio lands on this site. Its sections
 *  (the prints of that page alone) and its photos join the record, so an earlier copy's
 *  leftovers stay listed too; a record already kept starts again with this page only.
 *  Item 1231: before the page is written, so one cut off in between is on the list.
 *  Null: it couldn't be kept, so the page stays out. Else the list as it was. */
export async function addCopiedPage(siteId: string, from: string, prints: string[], media: string[], by: string, ways: string[] = []): Promise<{ was: CopiedRecord | null } | null> {
  let was: CopiedRecord | null = null;
  const out = await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => addToCopied(was = normalizeCopied(cur), from, new Date().toISOString(), prints, media, ways), by);
  return out ? { was } : null;
}
/** The page didn't land after all, so what it alone put on the list goes off it again. */
export async function dropCopiedPage(siteId: string, was: CopiedRecord | null, prints: string[], media: string[], by: string, ways: string[] = []): Promise<void> {
  const off = (list: string[] | undefined, mine: string[], had: string[] | undefined) => { const go = new Set(mine.filter((x) => !had?.includes(x))); return (list || []).filter((x) => !go.has(x)); };
  await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => {
    const rec = normalizeCopied(cur), had = was && !was.kept ? was : null;
    if (!rec) return cur;
    const rest = { ...rec, sections: off(rec.sections, prints, had?.sections), media: off(rec.media, media, had?.media), ways: off(rec.ways, ways, had?.ways) };
    return was && !holdsCopied(rest) ? was : rest;
  }, by);
}

/** Builder item 1205: the services, the questions and the set-up words that landed join the record too. */
export async function addCopiedWords(siteId: string, from: string, add: Partial<Pick<CopiedRecord, 'services' | 'questions' | 'setup' | 'ways'>>, by: string): Promise<boolean> {
  if (!add.services?.length && !add.questions?.length && !Object.keys(add.setup || {}).length && !add.ways?.length) return true;
  const out = await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => joinCopied(normalizeCopied(cur), from, new Date().toISOString(), add), by);
  await countAnew(siteId);
  return !!out;
}

/** The site's set-up now, part by part, or null when it couldn't be read. */
async function setupNow(siteId: string) {
  const [{ readSiteNow }, { siteParts }] = await Promise.all([import('../agency/kit_send.ts'), import('./kit_changes.ts')]);
  const now = await readSiteNow(siteId);
  return now.read_ok ? siteParts(now) : null;
}

/** "Keep them as they are": the studio has looked, and the copied words and
 *  photos may publish. Null when there is no record to keep. */
export async function keepCopied(siteId: string, by: string): Promise<CopiedRecord | null> {
  if (!(await readCopied(siteId))) return null;   // nothing to keep: never write an empty record
  const out = await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => {
    const rec = normalizeCopied(cur);
    return rec ? { ...rec, kept: true } : cur;
  }, by);
  return normalizeCopied(out);
}

/** The one thing to finish before publishing while copied words or photos are
 *  untouched (routes/room.ts and routes/publish.ts), or null. A failed read is
 *  no record: the check never blocks a site it can't read. The set-up is read only
 *  for a record that holds some of it (item 1205); `setup`: some of that still
 *  stands, or it couldn't be read, so the stop can go without a change to the draft. */
export async function copiedBlockerFor(siteId: string, content: unknown, mediaManifest: MediaManifestEntry[] | null | undefined, hosts: string[] = []): Promise<{ stop: CopiedStop | null; setup: boolean }> {
  const rec = await readCopied(siteId).catch(() => null);
  if (!rec || rec.kept) return { stop: null, setup: false };
  const parts = rec.setup ? await setupNow(siteId).catch(() => null) : null;
  const words = copiedWordsLeft(rec, content, parts, hosts);
  return {
    stop: copiedBlocker({ ...copiedLeftovers(rec, content, (mediaManifest || []).map((m) => m.media_id)), ...(words ? { words } : {}) }),
    setup: !!rec.setup && (!parts || !!words?.setup.length || !!words?.ways.some((w) => w.setup) || !!words?.links?.some((w) => w.setup)),
  };
}
