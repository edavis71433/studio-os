// ── A visitor's message is kept once, and told about once (builder item 1299) ──
// A message could be saved though the answer about it was an error, or never came. The visitor was asked to try again,
// their second try was taken for one that had arrived already, and nobody ever told the owner.
// Now a message's number is made from what it is: the site, who wrote, their words, and these ten minutes. Two sends of
// it at the same moment meet in the database, which keeps one. A second try tells about the first again, and so does a
// later look at one that couldn't be found at once. Whatever is told goes by the message's number (tellAbout in
// routes/commercial.ts), so it reaches each person once however many come by with it.
// What is left: two sends on either side of a ten-minute mark, in the same instant, are two messages; and when the
// server is stopped right after the save and the visitor doesn't come back, the owner hears from the bell, the Inbox
// and the next day's reminder, as for any message nobody answered.
import { svc, savedAfterAll } from './db.ts';
import { idFrom } from './one_time_id.ts';
import { filesOf, filePathsOf, removeFormFiles, type StoredFile } from './form_files.ts';
import { noteLeftBehind } from './undo_left.ts';
import { runAfterResponse } from './after_response.ts';

/** Builder item 131: the same words from the same person to the same site in this many minutes are one message. */
export const RESEND_WINDOW_MIN = 10;
/** The waits before something is looked for or sent again, once the visitor has their answer. (Tests shorten them.) */
export const later = { waits: [2_000, 6_000, 20_000] };
export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Tells everybody about a kept message: its number, and how many files came with it. */
export type Tell = (m: { id: string; files: number }) => Promise<unknown>;
type Row = { id: string; spam?: boolean; fields?: Record<string, unknown> | null };
const rowsOf = (r: { ok?: boolean; json?: unknown } | null): Row[] => (r?.ok && Array.isArray(r.json) ? r.json as Row[] : []);
const tellOf = (row: Row, tell: Tell) => tell({ id: row.id, files: filesOf(row.fields).length });

/** Did this message arrive already? The page's sender gives up after 15 seconds and invites a second try, and a slow
 *  answer may still have kept the first. It is told about again, in case nobody was. One kept as spam doesn't count: the
 *  same words sent properly are a message. Nor is another form's told about under this one: it has its own people. */
export async function arrivedBefore(siteId: string, sub: { email: string; phone: string; message: string }, form: string, tell: Tell): Promise<boolean> {
  const who = sub.email ? `email=eq.${encodeURIComponent(sub.email)}` : (sub.phone ? `phone=eq.${encodeURIComponent(sub.phone)}` : '');
  if (!who || !sub.message) return false;
  const since = new Date(Date.now() - RESEND_WINDOW_MIN * 60_000).toISOString();
  const r = await svc(`presence_form_submissions?site_id=eq.${siteId}&${who}&spam=eq.false&created_at=gte.${since}&select=id,message,fields&order=created_at.desc&limit=5`).catch(() => null);
  const row = rowsOf(r).find((x) => String((x as { message?: string }).message ?? '') === sub.message);
  if (!row) return false;
  if (String(row.fields?.__form ?? '') === form) runAfterResponse(tellOf(row, tell));
  return true;
}

/** Keeps the message, and tells about it once the visitor has their answer. False when it wasn't kept, or there is no
 *  telling: they are asked to try again. */
export async function keepMessage(row: { site_id: string; email: string; phone: string; message: string; spam: boolean; [k: string]: unknown }, files: StoredFile[], tell: Tell): Promise<boolean> {
  const who = row.email || row.phone;
  const id = !row.spam && who && row.message
    ? await idFrom(`message|${row.site_id}|${who}|${row.message}|${Math.floor(Date.now() / (RESEND_WINDOW_MIN * 60_000))}`)
    : crypto.randomUUID();
  const there = `presence_form_submissions?id=eq.${id}&site_id=eq.${row.site_id}&select=id,spam,fields&limit=1`;
  const ins = await svc('presence_form_submissions?select=id', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ ...row, id }) }).catch(() => ({ ok: false, status: 0 }));
  // saved though its answer was an error, or another send of it came first: the message that is there says which
  let found: Row | undefined;
  const saved = ins.ok || await savedAfterAll(ins, there, (r) => !!(found = rowsOf(r as { ok?: boolean; json?: unknown })[0]));
  if (saved) {
    const kept: Row = found || { id, spam: row.spam, fields: row.fields as Row['fields'] };
    await dropSpare(files, kept);
    if (!kept.spam) runAfterResponse(tellOf(kept, tell));   // its owner may have put it in Spam since
    return true;
  }
  if (saved === null) runAfterResponse(lookLater(there, files, row.spam ? async () => {} : tell));
  // round eight, review L05 #2: the message didn't save, so its files go again (nothing else would ever remove them)
  else if (files.length) await removeFormFiles(files.map((f) => f.path)).catch(() => false);
  return false;
}

/** This send's files that the kept message doesn't hold: another send of it came first, with its own. */
async function dropSpare(files: StoredFile[], kept: Row): Promise<void> {
  const held = new Set(filePathsOf(kept.fields)), spare = files.map((f) => f.path).filter((p) => !held.has(p));
  if (spare.length) await removeFormFiles(spare).catch(() => false);
}

/** With no telling whether a message was kept, it is looked for again: it may be there, and its writer may not come back.
 *  Never found, its files stay and Health says which, since a message without its photos can't be mended (item 1239). */
async function lookLater(there: string, files: StoredFile[], tell: Tell): Promise<void> {
  for (const ms of later.waits) {
    await wait(ms);
    const row = rowsOf(await svc(there).catch(() => null))[0];
    if (!row) continue;
    await dropSpare(files, row);
    if (!row.spam) await tellOf(row, tell);
    return;
  }
  if (files.length) await noteLeftBehind('a message’s files', `the answer about a message was lost, so these may belong to none: ${files.map((f) => f.path).join(', ')}`);
}
