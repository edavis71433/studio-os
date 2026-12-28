// ── A file made from another file (sales item 518, Dec 2026) ─────────────────
// Four notes on a file say which one it came from: the photo editor's copy (`edited_from`), a duplicate (`copy_of`), the
// file that took another's place (`replaces`), and (builder item 1229) one the server made from it another way (`made_from`:
// a picture without its background, a photo that came with a saved page or a template). One file can have more than one: a
// duplicate of an edited copy has both, and either can be put in the place of a third. Everything that asks what a file came
// from asks here. (Whose words a photo has is asked of the first three only: lib/photo_words.ts.)
import { UUID_RE } from './uuid.ts';

type Notes = Record<string, unknown> | null | undefined;
const MADE_FROM = ['edited_from', 'copy_of', 'replaces', 'made_from'];

/** The files this one was made from or took the place of, as its notes name them, each once. Pure. */
export function originalsOf(notes: Notes): string[] {
  return [...new Set(MADE_FROM.map((k) => String((notes || {})[k] ?? '').trim().toLowerCase()).filter((id) => UUID_RE.test(id)))];
}

/** Whose each original was when the copy was made (customer ids; none: the studio's own), as lib/file_owners.ts wrote
 *  it on the copy. Null when nothing was written about that one. Pure. */
export function ownersNoted(notes: Notes, original: string): string[] | null {
  const all = (notes || {}).original_owners;
  const who = all && typeof all === 'object' ? (all as Record<string, unknown>)[original] : null;
  return Array.isArray(who) ? who.map((c) => String(c).toLowerCase()).filter((c) => UUID_RE.test(c)) : null;
}
