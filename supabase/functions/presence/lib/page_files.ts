// ── Whose files are on a page for the studio's clients (sales item 448, Dec 2026) ──
// Settings, Client portal, "Pages for your clients": a page is shown to every client or to chosen ones, and it can
// hold files from the studio's Files, where every client's files are too. "Add a file" listed them all by name only
// and the save took any of them, so one wrong press put one client's file on a page the others open in their portal.
// Now the list says whose each file is for the people who see that page, and the save refuses a client's file that
// isn't everyone's who sees it, or one nobody can tell the owner of (item 518), until somebody says yes to that very
// file. Whose a file is comes from the one rule (lib/file_owners.ts), the same for the list and the save. Read by
// agency/routes.ts only, loaded when it's needed.
import { svc, mustRows } from './db.ts';
import { filesForPage, filesToAsk, filesToPickForPage, type FileRow, type FileToAsk } from './file_owners.ts';
import { normalizePages, yesKept, isId, type PortalPage } from './portal_pages.ts';
import { readReservedJsonOrThrow, RESERVED_NAMES } from './reserved_store.ts';

/** The files to pick from for a page: `who` is 'all', or the chosen clients' websites with commas between them
 *  (none chosen yet: as for all). */
export function pickForPage(studioSiteId: string, who: string | null) {
  const ids = String(who || '').split(',').filter(isId);
  return filesToPickForPage(studioSiteId, ids.length ? ids : 'all');
}

const whoseFile = (f: FileToAsk) => (f.unknown ? `We can’t tell whose “${f.name}” is.`
  : `“${f.name}” is ${f.customer}’s${f.others ? ` and ${f.others} other ${f.others === 1 ? 'client’s' : 'clients’'}` : ''} file.`);

/** Before a page is saved: null when it may be (the page then carries the yeses it stands on), or the answer that
 *  refuses it. `yes`: the ids of the files somebody has just said yes to. When whose they are can't be read, no. */
export async function mayShow(studioSiteId: string, page: PortalPage, yes: unknown): Promise<{ status: number; body: Record<string, unknown> } | null> {
  delete page.files_ok;   // only this check writes it, never a request
  const ids = [...new Set(page.items.map((i) => (i.kind === 'file' ? String(i.media_id || '') : '')).filter(isId))];
  if (!ids.length) return null;
  try {
    // also one in the Trash or made private since: it can come back while the page still has it
    const rows = mustRows(await svc(`presence_media?id=in.(${ids.join(',')})&site_id=eq.${studioSiteId}&select=id,storage_path,alt_text,mime,metadata`), 'the files on the page') as FileRow[];
    const others = filesToAsk(await filesForPage(studioSiteId, page.who, rows));
    if (!others.length) return null;
    const was = normalizePages(await readReservedJsonOrThrow(studioSiteId, RESERVED_NAMES.portalPages)).pages.find((p) => p.id === page.id);
    const said = new Set([...yesKept(was, page), ...(Array.isArray(yes) ? yes : []).map((x) => String(x).toLowerCase())]);
    const ask = others.filter((f) => !said.has(f.id));
    if (!ask.length) { page.files_ok = others.map((f) => f.id); return null; }
    const one = ask.length === 1;
    return { status: 409, body: { error: 'other_customer_file', files: ask,
      message: `Not saved. ${ask.map(whoseFile).join(' ')} Others would see ${one ? 'it' : 'them'} on this page. Take ${one ? 'it' : 'them'} off to save now, or reload Settings to be asked.` } };
  } catch (e) {
    console.error(`[portal-pages] whose file: ${String((e as Error)?.message || e)}`);
    return { status: 503, body: { error: 'try_again', message: 'We couldn’t check whose files these are just now, so nothing was saved. Try again in a moment.' } };
  }
}
