// Builder item 968: a business whose name is its web address ("BurbankPipePros.example") had an opening headline wider than
// a phone, and the whole page slid sideways with it. When a headline holds a word that long, the headline is as wide as its
// column and its words shrink to it; where there's room they keep their size. Any other headline is drawn as it always was.

/** About how wide the longest word is, in ems of a bold face. A browser may start a new line after a hyphen. */
const longest = (t: string): number => Math.max(0, ...t.split(/\s+|(?<=[-–—])/).map((w) =>
  [...w].reduce((n, c) => n + (/[.,:;'’!|iljI]/.test(c) ? .36 : /[MWmw@%&—]/.test(c) ? 1 : /[a-z]/.test(c) ? .62 : .72), 0)));

/** A headline longer than this is drawn smaller in the newer openings (lib/template_openings.ts .op-long), and a first draft's
 *  longer words go under it instead (lib/new_site_answers.ts). */
export const LONG_HEADLINE = 60;

/** What a headline's tag needs, and its words: `<h1${on}>${words}</h1>`. `safe` is the text, already escaped. */
export function fitHeadline(text: string, safe: string): { on: string; words: string } {
  const ems = longest(text).toFixed(1);
  if (Number(ems) <= 6.4) return { on: '', words: safe };   // as wide as the biggest headline can hold on a phone 320 wide
  return { on: ` style="width:100%;min-width:min(100%,${ems}em);container-type:inline-size"`, words: `<span style="display:block;font-size:min(1em,calc(100cqw / ${ems}))">${safe}</span>` };
}

/** Builder item 966, in a table's cell: every word stays whole, so only one longer than words are (an email or web address)
 *  is told where it may wrap: after an @, a dot, a slash, a dash or an underscore, and before a capital inside it, as in
 *  a business named by its web address (item 968). The words themselves never change. `longest` is what a line holds: 20
 *  letters in a cell or a button, more in a sentence, where a shorter one simply starts the next line. */
export const cellWords = (t: string, esc: (s: string) => string, longest = 20): string =>
  t.split(/(\s+)/).map((w) => (w.length > longest ? esc(w).replace(/([@./_-]|[a-z](?=[A-Z]))(?=.)/g, '$1<wbr>') : esc(w))).join('');
