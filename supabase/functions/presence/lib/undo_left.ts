// ── An undo that doesn't land is said, never swallowed (round eight, Dec 13 review, report 23 finding 2) ──
// A half-finished step is taken back by deleting what it made: "+ New site" when the site can't join
// the studio (agency/sites.ts), Create website for a customer (routes/customers.ts), a new customer
// account rolled back (commerce/account.ts, routes/sales.ts, routes/admin.ts). Those deletes were sent
// with `.catch(() => {})` and never checked, and until migration 0546 the database refused every one
// (the change log's trigger fired on the cascade). So the site, its customer record and its plan
// stayed, unlinked, the person read "please try again", and a second try made a second set.
// Now each undo says whether it landed. One that didn't is written to the server's error list
// (ops_errors, which Health shows, as a crash is) and logged, and the person is told.
import { svc } from './db.ts';

/** Added to a refusal whose undo didn't land. Plain words, for the person who pressed the button. */
export const LEFT_BEHIND = ' Part of what it started couldn’t be cleared away and may show up unlinked. It’s noted on the Health page.';

/** Write an undo that didn't land where Health shows it, and to the log. Never throws. */
export async function noteLeftBehind(what: string, detail: string): Promise<void> {
  console.error(`[undo] ${what} was left behind: ${detail}`);
  await svc('ops_errors', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ kind: `presence:undo ${what}`.slice(0, 160), detail: `An undo didn’t land, so ${what} was left behind: ${detail}`.slice(0, 800) }),
  }).catch(() => null);
}

/** Delete what a half-finished step made. True when the delete landed (finding nothing counts);
 *  false, and noted (noteLeftBehind), when the database refused it or didn't answer. */
export async function undoDelete(path: string, what: string): Promise<boolean> {
  const r = await svc(path, { method: 'DELETE' }).catch((e) => ({ ok: false, status: 0, json: null, text: String((e as Error)?.message || e) }));
  if (r.ok) return true;
  await noteLeftBehind(what, `${r.status} ${String(r.text || '').slice(0, 300)}`);
  return false;
}
