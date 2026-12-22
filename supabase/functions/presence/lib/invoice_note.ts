// ── The note a studio types on an invoice (sales item 438, Dec 22 2026) ──
// presence_invoices.description holds one of two things. Typed in "Note on the invoice", it is a word to the client:
// "Thank you for choosing us". Left blank, the server keeps its own name for the work there, made of the invoice's
// title: "Deposit", or "Deposit — A new website for Corner Café" (lib/client_words.ts withWork). Nothing told the two
// apart, so a typed note was on no paper, and Stripe's page asked $500 for "Thank you for choosing us".

/** The titles the server gives an invoice nobody named. */
const OWN_TITLES = ['Invoice', 'Deposit', 'Balance'];

/** What a person typed as the note, or '' when the words kept there are the server's own. `work` is the name the
 *  client knows the work by, when the caller has it: it finds the server's words under a title changed since. `lines`
 *  are the lines as printed: a note that only repeats one of them is that line. An invoice with no lines of its own is
 *  billed by these words, so there they are its line, and older ones read as they always did. Pure. */
export function typedNote(v: { title?: unknown; description?: unknown } | null | undefined, work: unknown = '', lines: Array<{ label?: unknown }> = []): string {
  const say = (x: unknown) => String(x ?? '').trim();
  const note = say(v?.description), known = say(work);
  const own = [say(v?.title), ...OWN_TITLES].some((t) => t && (note === t || note.startsWith(t + ' — '))) || (!!known && note.endsWith(' — ' + known));
  return own || lines.some((l) => say(l?.label).slice(0, 200) === note.slice(0, 200)) ? '' : note;
}
