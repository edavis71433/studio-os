// ── A project template carried one client's words to the next (sales item 611) ──
// "Save as a template" keeps a project's phases and steps word for word, and asked nothing, while a proposal and an agreement
// look at their words first. It is the same look (sales item 544, lib/client_book.ts), with every client of the studio another
// one, this project's own customer too. names_ok is the person's yes to it.
import { clientBook, list, othersNamed } from './client_book.ts';
import type { SavedProjectTemplate } from './project_templates.ts';

/** Null when the template names nobody, else the answer: what to ask, and what a page that can't ask yet shows. */
export async function templateNames(siteId: string, tpl: SavedProjectTemplate, me: string): Promise<{ status: number; body: Record<string, unknown> } | null> {
  const book = await clientBook(siteId, null, me).catch(() => null);
  if (!book) return { status: 503, body: { error: 'unavailable', message: 'We couldn’t check its steps against your clients’ names just now, so nothing was saved. Try again in a moment.' } };
  const found = othersNamed(book, tpl.milestones.flatMap((m) => [m.title, ...m.tasks.map((t) => t.title)]));
  if (!found.length) return null;
  const names = found.map((f) => f.name), says = list(found.slice(0, 4).map((f) => `“${f.near}”${f.by ? ` (the ${f.by} of ${f.name})` : ''}`));
  const reads = 'The next client whose project starts from this template would read that.', fix = 'Change those words, then save it again.';
  return { status: 409, body: { error: 'names_client', names, message: `The steps name ${list(names)}: ${says}. ${reads} Nothing was saved. ${fix}`,
    ask: { title: `The steps name ${list(names)}`, text: `It says ${says}.\n\n${reads}`, yes: 'Save it anyway', no: 'Don’t save it', not: `Not saved. ${fix}` } } };
}
