// ── The copy record's reads and writes (builder list item 145) ───────────────
// lib/site_layout.ts decides what counts as still copied (pure); these do the
// I/O: the record is ONE reserved row on the new site (lib/reserved_store.ts).
import { svc } from './db.ts';
import { readReservedJson, writeReservedJson, updateReservedJson, RESERVED_NAMES } from './reserved_store.ts';
import { normalizeCopied, joinCopied, copiedLeftovers, copiedBlocker, printSections } from './site_layout.ts';
import type { CopiedRecord, CopiedStop } from './site_layout.ts';
import { copiedWordsLeft, pageWays } from './copied_words.ts';
import { addToCopied } from './saved_pages.ts';
import type { MediaManifestEntry } from './serializer.ts';

/** The site's copy record, or null (none, unreadable, or malformed). */
export async function readCopied(siteId: string): Promise<CopiedRecord | null> {
  return normalizeCopied(await readReservedJson(siteId, RESERVED_NAMES.copiedFrom));
}

/** Record what just arrived: every section of the new site's draft, printed,
 *  its own copies of the photos and files, and every way to reach somebody in them (item 1205). */
export async function recordCopied(siteId: string, from: string, content: unknown, media: string[], by: string): Promise<boolean> {
  const rec: CopiedRecord = { from, at: new Date().toISOString(), sections: [...new Set(printSections(content).map((s) => s.print))], media, kept: false, ways: pageWays(content) };
  return writeReservedJson(siteId, RESERVED_NAMES.copiedFrom, rec, by);
}

/** Builder list item 216: a page saved to the studio landed on this site. Its sections
 *  (the prints of that page alone) and its photos join the record, so an earlier copy's
 *  leftovers stay listed too; a record already kept starts again with this page only. */
export async function addCopiedPage(siteId: string, from: string, prints: string[], media: string[], by: string, ways: string[] = []): Promise<boolean> {
  const out = await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => addToCopied(normalizeCopied(cur), from, new Date().toISOString(), prints, media, ways), by);
  return !!out;
}

/** Builder item 1205: the services, the questions and the set-up words that landed join the record too. */
export async function addCopiedWords(siteId: string, from: string, add: Partial<Pick<CopiedRecord, 'services' | 'questions' | 'setup' | 'ways'>>, by: string): Promise<boolean> {
  if (!add.services?.length && !add.questions?.length && !Object.keys(add.setup || {}).length && !add.ways?.length) return true;
  const out = await updateReservedJson(siteId, RESERVED_NAMES.copiedFrom, (cur) => joinCopied(normalizeCopied(cur), from, new Date().toISOString(), add), by);
  // the record isn't a change to the draft, so a count of what Publish waits for (lib/unfinished.ts) made while it landed goes
  await svc(`presence_sites?id=eq.${siteId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ unfinished_sections: null }) }).catch(() => null);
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
export async function copiedBlockerFor(siteId: string, content: unknown, mediaManifest: MediaManifestEntry[] | null | undefined): Promise<{ stop: CopiedStop | null; setup: boolean }> {
  const rec = await readCopied(siteId).catch(() => null);
  if (!rec || rec.kept) return { stop: null, setup: false };
  const parts = rec.setup ? await setupNow(siteId).catch(() => null) : null;
  const words = copiedWordsLeft(rec, content, parts);
  return {
    stop: copiedBlocker({ ...copiedLeftovers(rec, content, (mediaManifest || []).map((m) => m.media_id)), ...(words ? { words } : {}) }),
    setup: !!rec.setup && (!parts || !!words?.setup.length || !!words?.ways.some((w) => w.setup)),
  };
}
