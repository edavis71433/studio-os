// ── What the daily outside copies say when they stop: the row in Needs you, and the email (builder item 1210) ──
// For the database's copy and the uploaded files' together, from the facts ops/outside_copies.ts keeps. A file of its
// own, because Home and the hourly job use it and Health has no use for it, so Health doesn't load it.
import { COPY_PAGE, FILES_PAGE } from '../lib/github_pages.ts';
import { filesKept, type GithubKept, keptGithub, lateCopyRow, lateCopyWords, when, ZONE } from './outside_copies.ts';

/** The row for the daily copies, from what the ops row holds. When both have stopped it is still one row: they open the
 *  same page, and one cause usually stops the two. Its key names both, so the second one to stop is news. Its words are
 *  short, since a phone shows the first fifty letters or so, and its day is the later of the two, which is true of both. Pure. */
export function lateCopiesRow(outside: unknown): { gap: string; what: string } | null {
  const db = keptGithub(outside), files = filesKept(outside), one = lateCopyRow(db);
  if (!files.alarm) return one;
  const gap = `files:${files.alarm}`;
  if (!one) return { gap, what: files.copy_at ? `no outside copy of its uploaded files since ${when(files.copy_at)}` : 'its last few outside copies of the uploaded files all failed' };
  const at = db.copy_at && files.copy_at ? Math.max(Date.parse(db.copy_at), Date.parse(files.copy_at)) : 0;
  return { gap: `${one.gap}:${gap}`, what: at ? `no outside copy since ${new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: ZONE })} of its database or its files`
    : 'no outside copy of its database or its files has worked lately' };
}

/** The one email this hour's alarms ask for, or null: each alarm is emailed once, and both copies stopping in the same
 *  hour is one email that names both. Pure. */
export function alarmEmail(github: GithubKept, files: GithubKept | null, nowIso: string): { headline: string; html: string } | null {
  const db = github.emailed ? null : lateCopyWords(github, nowIso), up = !files || files.emailed ? null : lateCopyWords(files, nowIso, 'the uploaded files');
  const part = (w: typeof db, page: string) => (w ? `<p>${db && up ? `<b>${w.headline}.</b> ` : ''}${w.body}</p><p><a href="${page}">See the runs at GitHub</a></p>` : '');
  return db || up ? { headline: db && up ? 'No outside copy of the database or the uploaded files lately' : (db || up)!.headline,
    html: `${part(db, COPY_PAGE)}${part(up, FILES_PAGE)}<p>You get this once each time the copies stop.</p>` } : null;
}
